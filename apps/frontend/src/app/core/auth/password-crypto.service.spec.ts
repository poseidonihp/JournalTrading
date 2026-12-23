import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../http/api.client';
import { PasswordCryptoService } from './password-crypto.service';

// Mismos parámetros que la clave que genera `gen:rsa` en el backend.
const rsaKeyParams: RsaHashedKeyGenParams = {
  name: 'RSA-OAEP',
  modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: 'SHA-256',
};
const pemLinePattern = /.{1,64}/g;
const utf8Password = 'Contraseña-€-segura_123';

function bytesToBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
}

/** Exporta la clave pública en PEM SPKI, igual que `CryptoService.getPublicKeyPem`. */
async function toSpkiPem(publicKey: CryptoKey): Promise<string> {
  const der = new Uint8Array(await crypto.subtle.exportKey('spki', publicKey));
  const lines = bytesToBase64(der).match(pemLinePattern) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

async function setup() {
  const keyPair = await crypto.subtle.generateKey(rsaKeyParams, false, ['encrypt', 'decrypt']);
  const publicKey = await toSpkiPem(keyPair.publicKey);
  const get = vi.fn().mockResolvedValue({ publicKey });
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: ApiClient, useValue: { get } }],
  });
  return { get, privateKey: keyPair.privateKey, service: TestBed.inject(PasswordCryptoService) };
}

describe('PasswordCryptoService', () => {
  it('cifra con RSA-OAEP/SHA-256 y la clave privada recupera el password UTF-8', async () => {
    const { privateKey, service } = await setup();

    const cipher = await service.encrypt(utf8Password);
    const plain = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      privateKey,
      base64ToBytes(cipher),
    );

    expect(new TextDecoder().decode(plain)).toBe(utf8Password);
  });

  it('pide la clave pública al backend una sola vez', async () => {
    const { get, service } = await setup();

    await service.encrypt('primero');
    await service.encrypt('segundo');

    expect(get).toHaveBeenCalledExactlyOnceWith('auth/public-key');
  });
});
