import net from 'node:net';
import { config } from '../config';
import { HttpError } from '../lib/http';
import { storage } from './storage';

const EICAR_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export interface ScanResult {
  status: 'clean' | 'infected' | 'skipped' | 'error';
  detail: string;
}

function scanWithClamAv(stream: NodeJS.ReadableStream): Promise<{ infected: boolean; detail: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: config.clamav.host, port: config.clamav.port });
    let response = '';
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    socket.setTimeout(120_000);
    socket.on('timeout', () => {
      socket.destroy();
      finish(() => reject(new Error('ClamAV scan timed out')));
    });
    socket.on('error', (error) => finish(() => reject(error)));
    socket.on('connect', async () => {
      try {
        socket.write('zINSTREAM\0');
        for await (const chunk of stream) {
          const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
          const header = Buffer.alloc(4);
          header.writeUInt32BE(buffer.length, 0);
          socket.write(header);
          socket.write(buffer);
        }
        socket.write(Buffer.from([0, 0, 0, 0]));
      } catch (error) {
        socket.destroy();
        finish(() => reject(error));
      }
    });
    socket.on('data', (data) => {
      response += data.toString('utf8');
    });
    socket.on('end', () => {
      const trimmed = response.trim();
      if (/:\s*OK$/.test(trimmed)) {
        finish(() => resolve({ infected: false, detail: 'ClamAV: no threats found' }));
      } else if (/FOUND$/.test(trimmed)) {
        const signature = trimmed.split(':').pop()?.replace(/\s*FOUND$/, '').trim() || 'unknown';
        finish(() => resolve({ infected: true, detail: `ClamAV signature: ${signature}` }));
      } else {
        finish(() => reject(new Error(`Unexpected ClamAV response: ${trimmed.slice(0, 120)}`)));
      }
    });
  });
}

/**
 * Runs the configured malware scan against a stored object.
 * - EICAR anti-malware test signature is always checked as a fast heuristic.
 * - When CLAMAV_HOST is configured the full object is streamed to ClamAV.
 * - If ClamAV is configured but unreachable the upload is rejected (fail closed).
 */
export async function scanStoredObject(key: string): Promise<ScanResult> {
  let head: Buffer | null = null;
  try {
    head = await storage().readHead(key, 256 * 1024);
  } catch {
    head = null;
  }

  if (head && head.toString('latin1').includes(EICAR_SIGNATURE)) {
    return { status: 'infected', detail: 'EICAR anti-malware test signature detected' };
  }

  if (!config.clamav.host) {
    return {
      status: 'skipped',
      detail: 'No antivirus engine configured; heuristic signature check passed'
    };
  }

  try {
    const { stream } = await storage().openStream(key);
    const result = await scanWithClamAv(stream);
    if (result.infected) return { status: 'infected', detail: result.detail };
    return { status: 'clean', detail: result.detail };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown scan failure';
    console.error('[scan] ClamAV unavailable:', message);
    return { status: 'error', detail: `Malware scan unavailable: ${message}` };
  }
}

export function assertCleanScan(result: ScanResult): void {
  if (result.status === 'infected') {
    throw new HttpError(
      422,
      'malware_detected',
      'This file was blocked because it matched malware signatures.'
    );
  }
  if (result.status === 'error') {
    throw new HttpError(503, 'scan_unavailable', 'Malware scanning is temporarily unavailable. Please retry the upload.');
  }
}
