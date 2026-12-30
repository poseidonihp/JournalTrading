import {
  BadGatewayException,
  GatewayTimeoutException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env.validation';

/** Respuesta útil de una llamada al proveedor. */
export interface IOpenAiResult {
  content: string;
  inputTokens: number;
  outputTokens: number;
}

interface IChatCompletion {
  choices?: {
    message?: { content?: string | null; refusal?: string | null };
    finish_reason?: string;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

interface IProviderError {
  error?: { code?: string | null; type?: string | null; param?: string | null };
}

const httpBadRequest = 400;
const httpUnauthorized = 401;
const httpForbidden = 403;
const httpNotFound = 404;
const httpRequestTimeout = 408;
const httpConflict = 409;
const httpTooManyRequests = 429;
const retryableStatuses = new Set([httpRequestTimeout, httpConflict, httpTooManyRequests]);
const serverErrorFloor = 500;
const backoffBaseMs = 500;
const backoffFactor = 2;
const msPerSecond = 1000;
const providerErrorMessage = 'El proveedor de IA no pudo generar el análisis';

/**
 * Cliente mínimo de Chat Completions sobre `fetch` nativo. Se usa Chat
 * Completions y no la Responses API para que un `OPENAI_BASE_URL` distinto
 * sirva con un gateway compatible.
 * @class
 */
@Injectable()
export class OpenAiClient {
  private readonly logger = new Logger(OpenAiClient.name);

  constructor(private readonly config: ConfigService<Env, true>) {}

  /** Hay key y modelo: se puede pedir consejo. Sin esto el digest sigue vivo. */
  isEnabled(): boolean {
    return Boolean(this._apiKey() && this.model());
  }

  /** Identifica quién escribe el consejo; entra en la clave del cache. */
  fingerprint(): string {
    return this.isEnabled() ? `${this.model()}|${this._reasoningEffort()}` : 'disabled';
  }

  model(): string | null {
    return this.config.get('OPENAI_MODEL', { infer: true }) ?? null;
  }

  /**
   * Pide una respuesta estructurada al modelo configurado. `OPENAI_TIMEOUT_MS`
   * limita el total: con un límite por intento, los reintentos pasaban el corte
   * de Cloudflare.
   * @param {string} system - Instrucciones fijas
   * @param {string} user - Datos del periodo
   * @param {Record<string, unknown>} schema - JSON Schema del consejo
   * @returns {Promise<IOpenAiResult>}
   */
  async complete(
    system: string,
    user: string,
    schema: Record<string, unknown>,
  ): Promise<IOpenAiResult> {
    const model = this.model();
    const apiKey = this._apiKey();
    if (!model || !apiKey) {
      throw new ServiceUnavailableException('El análisis con IA no está configurado');
    }

    const reasoningEffort = this._reasoningEffort();
    const body = {
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_completion_tokens: this.config.get('OPENAI_MAX_OUTPUT_TOKENS', { infer: true }),
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'mentor_advice', strict: true, schema },
      },
      model,
    };

    const maxRetries = this.config.get('OPENAI_MAX_RETRIES', { infer: true });
    const deadline = Date.now() + this.config.get('OPENAI_TIMEOUT_MS', { infer: true });
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this._attempt(apiKey, body, deadline);
      } catch (error) {
        lastError = error;
        const backoffMs = backoffBaseMs * backoffFactor ** attempt;
        const hasTime = Date.now() + backoffMs < deadline;
        if (!isRetryable(error) || attempt === maxRetries || !hasTime) {
          throw error;
        }
        this.logger.warn(
          `OpenAiClient > complete - reintento ${attempt + 1} tras error transitorio`,
        );
        await delay(backoffMs);
      }
    }
    throw lastError instanceof Error ? lastError : new BadGatewayException(providerErrorMessage);
  }

  /**
   * Una sola llamada HTTP, con el tiempo que quede hasta el límite total.
   * @private
   * @param {string} apiKey - Credencial del proveedor
   * @param {object} body - Cuerpo del request
   * @param {number} deadline - Instante límite, en milisegundos
   * @returns {Promise<IOpenAiResult>}
   */
  private async _attempt(apiKey: string, body: object, deadline: number): Promise<IOpenAiResult> {
    const baseUrl = this.config.get('OPENAI_BASE_URL', { infer: true }).replace(/\/+$/, '');
    const response = await this._withTimeoutMessage(
      () =>
        fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Math.max(deadline - Date.now(), 1)),
        }),
      error => new RetryableProviderError(messageOf(error)),
    );

    if (!response.ok) {
      throw this._toException(response, await safeText(response));
    }

    // Con la respuesta ya empezada no se reintenta: la llamada ya se cobró.
    const payload = await this._withTimeoutMessage(
      async () => (await response.json()) as IChatCompletion,
      () => new BadGatewayException(providerErrorMessage),
    );
    const choice = payload.choices?.[0];
    const content = choice?.message?.content;
    if (!content) {
      throw this._toEmptyContentException(choice?.finish_reason, choice?.message?.refusal, payload);
    }
    return {
      content,
      inputTokens: payload.usage?.prompt_tokens ?? 0,
      outputTokens: payload.usage?.completion_tokens ?? 0,
    };
  }

  /**
   * Ejecuta una fase de la llamada y distingue el timeout de otros fallos.
   * @private
   * @param {() => Promise<T>} phase - Fase a ejecutar
   * @param {(error: unknown) => Error} toError - Traduce los demás fallos
   * @returns {Promise<T>}
   */
  private async _withTimeoutMessage<T>(
    phase: () => Promise<T>,
    toError: (error: unknown) => Error,
  ): Promise<T> {
    try {
      return await phase();
    } catch (error) {
      if (!isTimeout(error)) {
        throw toError(error);
      }
      const seconds = this.config.get('OPENAI_TIMEOUT_MS', { infer: true }) / msPerSecond;
      throw new GatewayTimeoutException(
        `El modelo tardó más de ${seconds} s en responder. Intenta de nuevo o baja OPENAI_REASONING_EFFORT en el .env.`,
      );
    }
  }

  /**
   * Una respuesta 200 sin contenido casi siempre es presupuesto agotado: en los
   * modelos de razonamiento `max_completion_tokens` cubre razonamiento + salida.
   * @private
   * @param {string | undefined} finishReason - Motivo de corte del proveedor
   * @param {string | null | undefined} refusal - Rechazo explícito del modelo
   * @param {IChatCompletion} payload - Respuesta completa, para el log
   * @returns {Error}
   */
  private _toEmptyContentException(
    finishReason: string | undefined,
    refusal: string | null | undefined,
    payload: IChatCompletion,
  ): Error {
    const reasoning = payload.usage?.completion_tokens_details?.reasoning_tokens ?? 0;
    this.logger.error(
      `OpenAiClient > _attempt - respuesta sin contenido (finish_reason=${finishReason}, tokens de razonamiento=${reasoning}, de salida=${payload.usage?.completion_tokens ?? 0})`,
    );
    if (refusal) {
      return new BadGatewayException('El modelo rechazó generar el análisis');
    }
    if (finishReason === 'length') {
      const budget = this.config.get('OPENAI_MAX_OUTPUT_TOKENS', { infer: true });
      return new BadGatewayException(
        `El modelo agotó los ${budget} tokens de salida razonando y no llegó a escribir el análisis. Sube OPENAI_MAX_OUTPUT_TOKENS en el .env.`,
      );
    }
    return new BadGatewayException('El proveedor de IA devolvió una respuesta vacía');
  }

  /**
   * Traduce el error del proveedor a una excepción Nest en español. Del cuerpo
   * sólo se loguea el código: el mensaje podría citar notas del trader.
   * @private
   * @param {Response} response - Respuesta del proveedor
   * @param {string} detail - Cuerpo devuelto
   * @returns {Error}
   */
  private _toException(response: Response, detail: string): Error {
    const { status } = response;
    const requestId = response.headers.get('x-request-id') ?? 'sin id';
    this.logger.error(
      `OpenAiClient > _attempt - el proveedor respondió ${status} (${describeError(detail)}, request=${requestId})`,
    );
    if (retryableStatuses.has(status) || status >= serverErrorFloor) {
      return new RetryableProviderError(`El proveedor de IA respondió ${status}`);
    }
    if (status === httpUnauthorized || status === httpForbidden) {
      return new ServiceUnavailableException('La credencial del proveedor de IA no es válida');
    }
    if (status === httpNotFound) {
      return new BadGatewayException(
        'El modelo de OPENAI_MODEL no existe o tu cuenta no tiene acceso a él',
      );
    }
    if (status === httpBadRequest) {
      return new BadGatewayException(
        'El modelo configurado rechazó la petición: revisa que soporte structured outputs, el valor de OPENAI_REASONING_EFFORT y que el contexto alcance',
      );
    }
    return new BadGatewayException(providerErrorMessage);
  }

  private _apiKey(): string | undefined {
    return this.config.get('OPENAI_API_KEY', { infer: true });
  }

  private _reasoningEffort(): string {
    return this.config.get('OPENAI_REASONING_EFFORT', { infer: true });
  }
}

/** Error transitorio: 408/409/429, 5xx o fallo de red. Sólo estos se reintentan. */
export class RetryableProviderError extends BadGatewayException {}

function isRetryable(error: unknown): boolean {
  return error instanceof RetryableProviderError;
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

/** Código, tipo y parámetro del error del proveedor; nunca su mensaje. */
function describeError(detail: string): string {
  try {
    const { error } = JSON.parse(detail) as IProviderError;
    return [error?.type, error?.code, error?.param].filter(Boolean).join(' · ') || 'sin código';
  } catch {
    return 'cuerpo no legible';
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Error de red hacia el proveedor de IA';
}
