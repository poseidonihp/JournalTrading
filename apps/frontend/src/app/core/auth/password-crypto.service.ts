import { Injectable, inject } from '@angular/core';
import type { PublicKeyResponse } from '@journal/shared-types';
import { ApiClient } from '../http/api.client';

// Debe coincidir con privateDecrypt del backend: OAEP y MGF1 con SHA-256.
const rsaOaepParams: RsaHashedImportParams = { name: 'RSA-OAEP', hash: 'SHA-256' };
// Cabecera, pie y espacios del PEM SPKI; el resto es DER en base64.
const pemArmorPattern = /-----(?:BEGIN|END) PUBLIC KEY-----|\s/g;

/**
 * Cifra el password con la clave pública RSA del backend antes de enviarlo.
 * Defensa en profundidad sobre HTTPS: evita que el password en claro aparezca
 * en logs accidentales (nginx, APM, devtools "Copy as cURL", etc.).
 * El backend descifra y luego compara con bcrypt — el storage sigue siendo hash.
 */
@Injectable({ providedIn: 'root' })
export class PasswordCryptoService {
  private readonly api = inject(ApiClient);
  private publicKey: CryptoKey | null = null;

  /** Cifra un password con RSA-OAEP (SHA-256) y devuelve base64. */
  async encrypt(password: string): Promise<string> {
    const key = await this._getPublicKey();
    const cipher = await crypto.subtle.encrypt(
      rsaOaepParams,
      key,
      new TextEncoder().encode(password),
    );
    return bytesToBase64(new Uint8Array(cipher));
  }

  private async _getPublicKey(): Promise<CryptoKey> {
    if (this.publicKey) return this.publicKey;
    const res = await this.api.get<PublicKeyResponse>('auth/public-key');
    this.publicKey = await crypto.subtle.importKey(
      'spki',
      pemToDer(res.publicKey),
      rsaOaepParams,
      false,
      ['encrypt'],
    );
    return this.publicKey;
  }
}

/** Extrae los bytes DER de una clave pública PEM SPKI. */
function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(pem.replace(pemArmorPattern, '')), char => char.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}
