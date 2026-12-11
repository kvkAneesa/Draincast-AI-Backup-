import React, { useEffect, useRef, useState } from 'react';
import { Usb } from 'lucide-react';
import { z } from 'zod';
import type { DrainAsset } from '../../types';
import { API_BASE_URL } from '../../services/api';

interface Port {
  getInfo(): { usbVendorId?: number };
  open(options: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  close(): Promise<void>;
}

const schema = z.object({
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{3,60}$/).transform(id => id.toUpperCase()),
  waterLevelDistanceCm: z.number().min(20).max(600),
  rainSensorRaw: z.number().int().min(0).max(4095),
}).strict();
type Reading = z.infer<typeof schema>;
type Link = { code: string; id: string; key: string; abort: AbortController; busy: boolean; first: boolean };

async function readLines(port: Port, signal: AbortSignal, receive: (line: string) => void) {
  await port.open({ baudRate: 115200 });
  try {
    if (signal.aborted || !port.readable) return;
    const reader = port.readable.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    signal.addEventListener('abort', cancel);
    try {
      const decoder = new TextDecoder();
      let partial = '';
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done || signal.aborted) break;
        const lines = (partial + decoder.decode(value, { stream: true })).split('\n');
        partial = lines.pop()!;
        if (partial.length > 512) partial = '';
        for (const line of lines) receive(line.trim());
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      reader.releaseLock();
    }
  } finally {
    await port.close();
  }
}

export function RealSensor({ drains, onSaved }: { drains: DrainAsset[]; onSaved: (code: string) => void }) {
  const serial = (navigator as Navigator & { serial?: { requestPort(): Promise<Port> } }).serial;
  const [sample, setSample] = useState<Reading>();
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState('Plug in the ESP32 with a USB data cable.');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const session = useRef<AbortController>();
  const link = useRef<Link>();
  const password = useRef<HTMLInputElement>(null);
  const drain = sample && drains.find(d => !d.isDemo && d.device?.deviceId === sample.deviceId);

  function stopSaving(message: string) {
    link.current?.abort.abort();
    link.current = undefined;
    setSaving(false);
    setNotice(message);
  }

  useEffect(() => () => {
    session.current?.abort();
    link.current?.abort.abort();
    link.current = undefined;
  }, []);

  useEffect(() => {
    if (link.current && (link.current.code !== drain?.drainId || link.current.id !== sample?.deviceId)) {
      stopSaving('Saving stopped. Check the sensor and field drain.');
    }
  }, [drain?.drainId, sample?.deviceId]);

  async function upload(reading: Reading) {
    const target = link.current;
    if (!target || target.busy || target.id !== reading.deviceId) return;
    target.busy = true;
    const timer = window.setTimeout(() => target.abort.abort(), 12000);
    try {
      // Keep device authentication separate from the browser's user session.
      const response = await fetch(API_BASE_URL + '/iot/readings', {
        method: 'POST', signal: target.abort.signal, redirect: 'error', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'x-device-api-key': target.key },
        body: JSON.stringify({ ...reading, expectedFieldDrain: target.code }),
      });
      if (!response.ok) throw new Error();
      const { data } = await response.json();
      if (target !== link.current) return;
      if (data?.provenance !== 'IOT_DEVICE' || data.drainCode !== target.code) throw new Error();
      setNotice('Saved to ' + target.code + ' · ' + new Date().toLocaleTimeString());
      if (target.first) onSaved(target.code);
      target.first = false;
    } catch {
      if (target === link.current) stopSaving('Upload unconfirmed. Check the device key and server.');
    } finally {
      clearTimeout(timer);
      target.busy = false;
    }
  }

  async function connect() {
    if (!serial || session.current) return;
    const controller = new AbortController();
    session.current = controller;
    setActive(true);
    setStatus('Choose your ESP32 USB port.');
    let end = 'USB disconnected.';
    let timeout: number | undefined;
    const watch = () => {
      clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        setSample(undefined);
        setStatus('No recent readings. Check the USB firmware and cable.');
      }, 16000);
    };
    try {
      const port = await serial.requestPort();
      if (controller.signal.aborted) return;
      if (port.getInfo().usbVendorId === undefined) {
        end = 'Choose a wired USB port for the ESP32.';
        return;
      }
      setStatus('Waiting for sensor readings…');
      watch();
      await readLines(port, controller.signal, line => {
        if (!line.startsWith('DC1 ') && !line.startsWith('[SENSOR]')) return;
        watch();
        try {
          const reading = schema.parse(JSON.parse(line.slice(4)));
          setSample(reading);
          setStatus('USB · ' + reading.deviceId + ' · ' + new Date().toLocaleTimeString());
          void upload(reading);
        } catch {
          setSample(undefined);
          setStatus(line.startsWith('[SENSOR]') ? 'No valid ultrasonic echo.' : 'Invalid sensor packet ignored.');
        }
      });
    } catch (err) {
      end = err instanceof DOMException && err.name === 'NotFoundError'
        ? 'No port selected.' : 'USB unavailable. Check the cable and close Serial Monitor.';
    } finally {
      clearTimeout(timeout);
      session.current = undefined;
      stopSaving('');
      setSample(undefined);
      setActive(false);
      setStatus(controller.signal.aborted ? 'USB disconnected.' : end);
    }
  }

  return (
    <section aria-label="Real Sensor" className="dc-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Usb className="h-9 w-9 rounded-xl bg-sky-50 p-2 text-blue-700" />
          <div>
            <h2 className="font-semibold">Real Sensor</h2>
            <p role="status" className="text-xs text-slate-600">{serial ? status :
              'USB access requires desktop Chrome or Edge on localhost or HTTPS.'}</p>
          </div>
        </div>
        <button type="button" disabled={!serial} className="dc-btn-primary"
          onClick={() => active ? session.current?.abort() : void connect()}>
          {active ? 'Disconnect USB' : 'Connect ESP32 via USB'}
        </button>
      </div>
      {sample && <>
        <div className="flex flex-wrap gap-4 text-sm">
          <span>Distance to water <strong>{sample.waterLevelDistanceCm} cm</strong></span>
          <span>Rain sensor <strong>{sample.rainSensorRaw} ADC</strong></span>
          <span className="text-blue-800">{saving ? 'Saving readings' : 'Preview only'}</span>
        </div>
        {drain ? <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{drain.name} · {drain.drainId}</span>
          {!saving && <input key={sample.deviceId} type="password" ref={password} autoComplete="off"
            className="dc-input sm:w-52" aria-label="Device API key" placeholder="Device API key" />}
          <button type="button" className="dc-btn-secondary" onClick={() => {
            if (saving) return stopSaving('Saving stopped.');
            const key = password.current?.value.trim();
            if (!key) return setNotice('Enter the key from device registration.');
            password.current!.value = '';
            link.current = { key, code: drain.drainId, id: sample.deviceId, abort: new AbortController(), busy: false, first: true };
            setSaving(true);
            setNotice('Waiting for the next sample…');
          }}>{saving ? 'Stop saving' : 'Start saving'}</button>
        </div> : <p className="text-xs">To save, link {sample.deviceId} to a field drain in Settings and show production data.</p>}
      </>}
      {notice && <p className="text-xs" role="status">{notice}</p>}
    </section>
  );
}
