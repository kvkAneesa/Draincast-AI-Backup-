import React, { useEffect, useState } from 'react';

export type Position = [number, number];
type City = [string, number, number];

// Approximate city centres for immediate selection even without network access.
const cities: City[] = [
  ['Ahmedabad',23.0225,72.5714], ['Amaravati',16.573,80.358],
  ['Bengaluru',12.9716,77.5946], ['Bhopal',23.2599,77.4126],
  ['Bhubaneswar',20.2961,85.8245], ['Chandigarh',30.7333,76.7794],
  ['Chennai',13.0827,80.2707], ['Delhi',28.6139,77.209],
  ['Guntur',16.3067,80.4365], ['Guwahati',26.1445,91.7362],
  ['Hyderabad',17.385,78.4867], ['Indore',22.7196,75.8577],
  ['Jaipur',26.9124,75.7873], ['Kadapa',14.4673,78.8242],
  ['Kochi',9.9312,76.2673], ['Kolkata',22.5726,88.3639],
  ['Lucknow',26.8467,80.9462], ['Mumbai',19.076,72.8777],
  ['Nagpur',21.1458,79.0882], ['Nellore',14.4426,79.9865],
  ['Patna',25.5941,85.1376], ['Pune',18.5204,73.8567],
  ['Surat',21.1702,72.8311], ['Thiruvananthapuram',8.5241,76.9366],
  ['Tirupati',13.6288,79.4192], ['Vijayawada',16.5062,80.648],
  ['Visakhapatnam',17.6868,83.2185], ['Warangal',17.9689,79.5941],
];
type Result = { name: string; admin1?: string; latitude: number; longitude: number;
  country_code: string; feature_code: string };

export function IndiaLocation({ onPick, live, status, manual, extra, label = 'Location source' }: {
  label?: string;
  extra?: {
    value?: string;
    options: { value: string; label: string }[];
    onSelect: (value: string) => void;
  };
  onPick: (city: City | null) => void;
  live: boolean;
  status?: string;
  manual?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<City[]>([]);
  const [chosen, setChosen] = useState<City>();
  const [message, setMessage] = useState('');
  useEffect(() => { if (manual || live) setChosen(undefined); }, [manual, live]);
  const term = query.trim().toLowerCase();
  useEffect(() => {
    setResults([]);
    setMessage('');
    if (term.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ name: term, countryCode: 'IN', count: '30' });
        const response = await fetch('https://geocoding-api.open-meteo.com/v1/search?' + params,
          { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data: { results?: Result[] } = await response.json();
        if (controller.signal.aborted) return;
        const matches = (data.results || []).filter(r => r.country_code === 'IN' &&
          r.feature_code?.startsWith('PPL') && Number.isFinite(r.latitude) && Number.isFinite(r.longitude));
        setResults(matches.map(r => [[r.name, r.admin1].filter(Boolean).join(', '), r.latitude, r.longitude]));
        if (!matches.length) setMessage('No additional cities found.');
      } catch {
        if (!controller.signal.aborted) setMessage('Online search unavailable. Choose a listed city.');
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  const options = Array.from(new Set([
    ...(!live && !extra?.value && chosen ? [chosen] : []),
    ...cities.filter(([name]) => name.toLowerCase().includes(term)), ...results,
  ]));
  return <div className="space-y-2">
    <div className="grid gap-2 sm:grid-cols-2">
      <select aria-label={label} className="dc-input min-w-0" value={extra?.value ?? (live ? 'live' : chosen ? 'city-0' : 'manual')}
        onChange={e => {
          const value = e.target.value;
          if (extra?.options.some(option => option.value === value)) {
            setChosen(undefined);
            setQuery('');
            extra.onSelect(value);
            return;
          }
          const city = value === 'live' ? undefined : options[Number(value.slice(5))];
          setChosen(city);
          setQuery('');
          onPick(city || null);
        }}>
        <option value="live">My live location</option>
        {!live && !extra?.value && !chosen && <option disabled value="manual">Custom location</option>}
        <optgroup label="Cities in India">
          {options.map(([name], i) => <option key={i} value={`city-${i}`}>{name}</option>)}
        </optgroup>
        {extra && <optgroup label="Drainage network">
          {extra.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </optgroup>}
      </select>
      <input className="dc-input" aria-label="Search Indian cities" placeholder="Search Indian cities"
        value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} />
    </div>
    {term && <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto">
      {options.filter(c => c !== chosen).map((city, i) =>
        <button key={i} type="button" className="dc-btn-secondary text-xs" onClick={() => {
          setChosen(city); setQuery(''); onPick(city);
        }}>{city[0]}</button>)}
    </div>}
    <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-600">
      <span role="status">{message || status}</span>
      <a href="https://open-meteo.com/en/docs/geocoding-api" target="_blank" rel="noreferrer">City search · Open-Meteo / GeoNames</a>
    </div>
  </div>;
}

export function useLivePosition(enabled: boolean) {
  const [position, setPosition] = useState<Position>();
  const [error, setError] = useState('');
  useEffect(() => {
    setPosition(undefined);
    setError('');
    if (!enabled) return;
    let active = true;
    const unavailable = () => {
      if (active) {
        setPosition(undefined);
        setError('Live location unavailable. Allow location access or select a city.');
      }
    };
    if (!navigator.geolocation) return unavailable();
    const id = navigator.geolocation.watchPosition(({ coords }) => {
      if (!active) return;
      setError('');
      setPosition([coords.latitude, coords.longitude]);
    }, unavailable, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
    return () => { active = false; navigator.geolocation.clearWatch(id); };
  }, [enabled]);
  return { position, unavailable: Boolean(error), status: error || (position ? 'Live location active' : 'Finding your location…') };
}
