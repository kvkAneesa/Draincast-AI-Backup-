import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DrainAsset, RiskCategory } from '../../types';

type Point = { lat: number; lng: number };
type Place = {
  fetchFields(options: { fields: string[] }): Promise<unknown>;
  location?: { toJSON(): Point };
  formattedAddress?: string;
};
type MapView = { panTo(point: Point): void; setZoom(level: number): void };
type Marker = HTMLElement & { map: MapView | null };
type Maps = {
  Map: new (node: HTMLElement, options: object) => MapView;
  marker: { AdvancedMarkerElement: new (options: object) => Marker };
  InfoWindow: new (options: object) => { open(options: object): void; close(): void };
  places: { PlaceAutocompleteElement: new () => HTMLElement };
  Geocoder: new () => {
    geocode(options: { location: Point }): Promise<{ results: { formatted_address: string }[] }>;
  };
};

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
let loading: Promise<Maps> | undefined;
const authFailure = 'draincast:maps-auth-failure';
let failed = false;

function loadMaps() {
  return loading ??= new Promise<Maps>((resolve, reject) => {
    const host = window as Window & {
      google?: { maps: Maps };
      gm_authFailure?: () => void;
      drainCastMapsReady?: () => void;
    };
    const script = document.createElement('script');
    const timer = window.setTimeout(() => reject(new Error('Maps timeout')), 12000);
    host.gm_authFailure = () => {
      failed = true;
      window.dispatchEvent(new Event(authFailure));
      reject(new Error('Maps authorization failed'));
    };
    host.drainCastMapsReady = () => {
      clearTimeout(timer);
      const maps = host.google?.maps;
      if (maps?.Map && maps.marker && maps.places) resolve(maps);
      else reject(new Error('Maps unavailable'));
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Maps unavailable'));
    };
    script.async = true;
    script.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({
      key, loading: 'async', libraries: 'marker,places,geocoding', callback: 'drainCastMapsReady',
    });
    document.head.append(script);
  });
}

export function useGoogleMaps() {
  const [maps, setMaps] = useState<Maps | null>(null);
  useEffect(() => {
    if (!key || failed) return;
    let active = true;
    const fallback = () => { if (active) setMaps(null); };
    window.addEventListener(authFailure, fallback);
    loadMaps().then(api => { if (active && !failed) setMaps(api); }, fallback);
    return () => {
      active = false;
      window.removeEventListener(authFailure, fallback);
    };
  }, []);
  return maps;
}

export function PlaceSearch({ maps, onPick }: {
  maps: Maps;
  onPick: (point: Point, address: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const widget = new maps.places.PlaceAutocompleteElement();
    widget.style.width = '100%';
    container.current!.append(widget);
    let revision = 0;
    const select = async (event: Event) => {
      const id = ++revision;
      try {
        const place = (event as Event & { placePrediction: { toPlace(): Place } }).placePrediction.toPlace();
        await place.fetchFields({ fields: ['location', 'formattedAddress'] });
        if (id !== revision) return;
        if (!place.location || !place.formattedAddress) throw new Error();
        setError(false);
        onPick(place.location.toJSON(), place.formattedAddress);
      } catch {
        if (id === revision) setError(true);
      }
    };
    widget.addEventListener('gmp-select', select);
    widget.addEventListener('gmp-error', () => setError(true));
    return () => {
      revision++;
      widget.removeEventListener('gmp-select', select);
      widget.remove();
    };
  }, [maps, onPick]);
  return <div>
    <div ref={container} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
    {error && <p role="status" className="text-xs text-red-700">Place search unavailable. Enter the location manually.</p>}
  </div>;
}

export function DrainMap({ maps, drains, center, selected, focus, live, colors, onOpen, children }: {
  maps: Maps;
  drains: DrainAsset[];
  center: [number, number];
  selected?: DrainAsset;
  focus?: [number, number];
  live: boolean;
  colors: Record<RiskCategory, string>;
  onOpen: (code: string) => void;
  children: React.ReactNode;
}) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<MapView | null>(null);
  const [popup] = useState(() => document.createElement('div'));
  const [lat, lng] = center;
  useEffect(() => {
    map.current = new maps.Map(node.current!, {
      center: { lat, lng }, zoom: 12, mapTypeControl: false,
      mapId: import.meta.env.VITE_GOOGLE_MAP_ID || 'DEMO_MAP_ID',
    });
    return () => { map.current = null; };
  }, [maps, lat, lng]);

  useEffect(() => {
    const view = map.current!;
    const info = new maps.InfoWindow({ content: popup });
    const markers = drains.map(drain => {
      const [lng, lat] = drain.location.coordinates;
      const dot = document.createElement('div');
      dot.className = drain === selected ? 'w-7 h-7 rounded-full border-4 border-slate-900' :
        'w-5 h-5 rounded-full border-2 border-slate-900';
      dot.style.backgroundColor = colors[drain.latestRiskCategory] || '#64748B';
      const marker = new maps.marker.AdvancedMarkerElement({
        map: view, position: { lat, lng }, title: drain.drainId + ' · ' + drain.name,
        gmpClickable: true, anchorTop: '-50%',
      });
      marker.append(dot);
      marker.addEventListener('gmp-click', () => onOpen(drain.drainId));
      if (drain === selected) {
        view.panTo({ lat, lng });
        view.setZoom(16);
        info.open({ map: view, anchor: marker, shouldFocus: false });
      }
      return marker;
    });
    return () => {
      info.close();
      markers.forEach(marker => { marker.map = null; });
    };
  }, [maps, drains, selected, onOpen, popup, lat, lng]);
  useEffect(() => {
    if (!focus) return;
    const view = map.current!;
    const position = { lat: focus[0], lng: focus[1] };
    if (!selected) view.panTo(position);
    if (!live) return;
    const marker = new maps.marker.AdvancedMarkerElement({
      map: view, position, title: 'My live location', anchorTop: '-50%',
    });
    const dot = document.createElement('div');
    dot.className = 'h-5 w-5 rounded-full border-2 border-white bg-[#3666da] shadow-md';
    marker.append(dot);
    return () => { marker.map = null; };
  }, [focus, live, selected, maps, lat, lng]);
  return <>
    <div className="h-full w-full" ref={node} />
    {selected && createPortal(children, popup)}
  </>;
}
