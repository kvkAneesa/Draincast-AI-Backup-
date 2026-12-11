import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RealSensor } from '../components/common/RealSensor';
import type { DrainAsset } from '../types';

const packet = { deviceId: 'REAL-SENSOR-001', waterLevelDistanceCm: 68.6, rainSensorRaw: 1950 };
const drain = { drainId: 'FIELD-1', isDemo: false, device: { deviceId: packet.deviceId } } as DrainAsset;
const line = 'DC1 ' + JSON.stringify(packet) + '\r\n';

function setup(usb = true) {
  let input!: ReadableStreamDefaultController<Uint8Array>;
  const port = {
    getInfo: () => usb ? { usbVendorId: 0x10c4 } : {},
    open: vi.fn(), close: vi.fn(),
    readable: new ReadableStream<Uint8Array>({ start(controller) { input = controller; } }),
  };
  Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => port } });
  const post = vi.fn(async () => ({ ok: true, json: async () => ({
    data: { provenance: 'IOT_DEVICE', drainCode: drain.drainId },
  }) }));
  vi.stubGlobal('fetch', post);
  const onSaved = vi.fn();
  render(<RealSensor drains={[drain]} onSaved={onSaved} />);
  fireEvent.click(screen.getByText('Connect ESP32 via USB'));
  return { send: (text: string) => input.enqueue(new TextEncoder().encode(text)), port, post, onSaved };
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serial');
  vi.unstubAllGlobals();
});

it('reads wired packets, saves only after consent and releases the port', async () => {
  const { send, port, post, onSaved } = setup();
  send(line.replace('1950', '4096'));
  await screen.findByText('Invalid sensor packet ignored.');
  send('boot\n' + line.slice(0, 18));
  send(line.slice(18));
  await screen.findByText('68.6 cm');
  expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 });
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Device API key'), { target: { value: 'test-key' } });
  fireEvent.click(screen.getByText('Start saving'));
  send(line);
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(drain.drainId));
  expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/iot\/readings$/), expect.objectContaining({
    headers: expect.objectContaining({ 'x-device-api-key': 'test-key' }),
    body: JSON.stringify({ ...packet, expectedFieldDrain: drain.drainId }),
  }));
  fireEvent.click(screen.getByText('Disconnect USB'));
  await waitFor(() => expect(port.close).toHaveBeenCalledOnce());
  expect(port.readable.locked).toBe(false);
});

it('rejects non-USB ports before opening them', async () => {
  const { port } = setup(false);
  await screen.findByText(/Choose a wired USB/);
  expect(port.open).not.toHaveBeenCalled();
});
