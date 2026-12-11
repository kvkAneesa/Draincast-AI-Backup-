import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../contexts/DataModeContext', () => ({ useDataMode: () => ({ globalSearch: '', dataMode: 'DEMO' }) }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../services/api', () => ({ api: { get: async () => ({ data: { data: [] } }) } }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'geolocation');
});

test('live position stops when switching to a city and ignores late fixes', async () => {
  const { useLivePosition } = await import('../components/common/IndiaLocation');
  const watchPosition = vi.fn(() => 42);
  const clearWatch = vi.fn();
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { watchPosition, clearWatch } });
  const { result, rerender } = renderHook((enabled: boolean) => useLivePosition(enabled), { initialProps: true });
  const fix = (watchPosition.mock.calls[0] as unknown as [PositionCallback])[0];
  act(() => fix({ coords: { latitude: 16, longitude: 80 } } as GeolocationPosition));
  expect(result.current.position).toEqual([16, 80]);
  rerender(false);
  expect(clearWatch).toHaveBeenCalledWith(42);
  act(() => fix({ coords: { latitude: 1, longitude: 2 } } as GeolocationPosition));
  expect(result.current.position).toBeUndefined();
});

test('report GPS waits for consent, fills address, supports city and place selection and auth fallback', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-only');
  const { CitizenReportingPage } = await import('../pages/CitizenReportingPage');
  const gps = vi.fn(success => success({ coords: { latitude: 16.52, longitude: 80.62 } }));
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: gps } });
  const geocode = vi.fn(async () => ({ results: [{ formatted_address: 'Test street' }] }));
  const widget = document.createElement('div');
  vi.stubGlobal('google', { maps: {
    Map: class {}, marker: {}, places: { PlaceAutocompleteElement: function () { return widget; } },
    Geocoder: class { geocode = geocode; },
  } });
  render(<MemoryRouter><CitizenReportingPage /></MemoryRouter>);
  act(() => Reflect.get(window, 'drainCastMapsReady')());
  fireEvent.click(await screen.findByLabelText(/Send GPS/));
  expect(gps).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText(/I consent/));
  await screen.findByDisplayValue('Test street');
  expect(geocode).toHaveBeenCalledWith({ location: { lat: 16.52, lng: 80.62 } });
  fireEvent.change(screen.getByLabelText('Search Indian cities'), { target: { value: 'vijay' } });
  fireEvent.click(screen.getByRole('button', { name: 'Vijayawada' }));
  expect(screen.getByLabelText('Latitude')).toHaveValue(16.5062);
  expect(screen.getByLabelText('Longitude')).toHaveValue(80.648);
  fireEvent(widget, Object.assign(new Event('gmp-select'), {
    placePrediction: { toPlace: () => ({ fetchFields: async () => {}, formattedAddress: 'Test landmark',
      location: { toJSON: () => ({ lat: 15, lng: 78 }) } }) },
  }));
  await screen.findByDisplayValue('Test landmark');
  expect(screen.getByLabelText('Latitude')).toHaveValue(15);
  act(() => Reflect.get(window, 'gm_authFailure')());
  await waitFor(() => expect(widget.isConnected).toBe(false));
  expect(screen.getByLabelText('Longitude')).toHaveValue(78);
});

test('a Google marker uses GeoJSON longitude first and opens the corresponding drain', async () => {
  const { DrainMap } = await import('../components/common/GoogleLocation');
  const marker = document.createElement('div');
  const createMarker = vi.fn(function () { return marker; });
  const maps = {
    Map: class {}, marker: { AdvancedMarkerElement: createMarker },
    InfoWindow: class { close() {} },
  };
  const onOpen = vi.fn();
  const drain = { drainId: 'D1', name: 'Test', location: { coordinates: [80, 16] } };
  const props = { maps, drains: [drain], center: [16, 80], live: false, colors: {}, onOpen };
  render(<DrainMap {...props as unknown as React.ComponentProps<typeof DrainMap>}>Test</DrainMap>);
  expect(createMarker).toHaveBeenCalledWith(expect.objectContaining({ position: { lat: 16, lng: 80 } }));
  fireEvent(marker, new Event('gmp-click'));
  expect(onOpen).toHaveBeenCalledWith('D1');
});

test('city search filters international matches and returns the Indian city', async () => {
  const { IndiaLocation } = await import('../components/common/IndiaLocation');
  const city = { name: 'Mysuru', admin1: 'Karnataka', feature_code: 'PPL', latitude: 12.3, longitude: 76.65 };
  const fetchCities = vi.fn(async () => ({ ok: true, json: async () => ({ results: [
    { ...city, country_code: 'IN' }, { ...city, name: 'Elsewhere', country_code: 'US' },
  ] }) }));
  vi.stubGlobal('fetch', fetchCities);
  const onPick = vi.fn();
  render(<IndiaLocation live onPick={onPick} />);
  fireEvent.change(screen.getByLabelText('Search Indian cities'), { target: { value: 'mysur' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Mysuru, Karnataka' }));
  expect(fetchCities).toHaveBeenCalledWith(expect.stringContaining('countryCode=IN'), expect.anything());
  expect(onPick).toHaveBeenCalledWith(['Mysuru, Karnataka', 12.3, 76.65]);
});

test('dashboard weather defaults to GPS and keeps the selected city on refresh', async () => {
  const { LiveWeatherWidget } = await import('../components/common/LiveWeatherWidget');
  const { api } = await import('../services/api');
  const get = vi.spyOn(api, 'get');
  const clearWatch = vi.fn();
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    watchPosition(success: PositionCallback) {
      success({ coords: { latitude: 16.513, longitude: 80.627 } } as GeolocationPosition);
      return 99;
    },
    clearWatch,
  } });
  try {
    render(<LiveWeatherWidget />);
    const selector = screen.getByLabelText('Weather location selector');
    expect(selector).toHaveValue('live');
    await waitFor(() => expect(get).toHaveBeenCalledWith('/weather/current', { params: { q: '16.51,80.63' } }));
    const option = screen.getByRole('option', { name: 'Kadapa' }) as HTMLOptionElement;
    fireEvent.change(selector, { target: { value: option.value } });
    expect(clearWatch).toHaveBeenCalledWith(99);
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/weather/current', { params: { q: '14.4673,78.8242' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Sync Weather' }));
    await waitFor(() => expect(get).toHaveBeenLastCalledWith('/weather/current', {
      params: { q: '14.4673,78.8242', refresh: 'true' },
    }));
  } finally {
    get.mockRestore();
  }
});
