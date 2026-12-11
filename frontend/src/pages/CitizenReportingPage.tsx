import { IndiaLocation } from '../components/common/IndiaLocation';
import { PlaceSearch, useGoogleMaps } from '../components/common/GoogleLocation';
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { MapPin, Send, Search, CheckCircle2, Shield, LocateFixed } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { useAuth } from '../contexts/AuthContext';
import { CitizenReportItem, DrainAsset } from '../types';
import { PageHeader, ErrorBanner, LoadingState, EmptyState } from '../components/common/StateBlocks';
import { ProvenanceBadge, StatusBadge } from '../components/common/Badges';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const reportSchema = z.object({
  title: z.string().min(4, 'Title must be at least 4 characters').max(160),
  description: z.string().min(10, 'Provide at least 10 characters describing the issue').max(1500),
  category: z.enum([
    'WATERLOGGING',
    'VISIBLE_OVERFLOW',
    'VISIBLE_DEBRIS',
    'SUSPECTED_OBSTRUCTION',
    'DAMAGED_INFRASTRUCTURE',
    'OTHER',
  ]),
  drainCode: z.string().optional(),
  locationText: z.string().min(3, 'Enter a street, landmark, or area name').max(240),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  gpsConsentGranted: z.boolean().default(false),
});

type ReportFormValues = z.infer<typeof reportSchema>;

export function CitizenReportingPage() {
  const { dataMode, globalSearch } = useDataMode();
  const { user } = useAuth();
  const [reports, setReports] = useState<CitizenReportItem[]>([]);
  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tracking lookup
  const [trackId, setTrackId] = useState('');
  const [trackedReport, setTrackedReport] = useState<CitizenReportItem | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  const form = useForm<ReportFormValues>({
    resolver: zodResolver(reportSchema),
    defaultValues: {
      category: 'WATERLOGGING',

      gpsConsentGranted: false,
    },
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const repRes = await api.get('/reports', { params: { dataMode } });
      setReports(repRes.data.data || []);
      if (user) {
        const drainRes = await api.get('/drains', { params: { dataMode } });
        setDrains(drainRes.data.data || []);
      } else {
        setDrains([]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load citizen reports.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const maps = useGoogleMaps();
  const [source, setSource] = useState<'live' | 'city' | 'manual'>('live');
  const [locating, setLocating] = useState(false);
  const consent = form.watch('gpsConsentGranted');
  const [lookupAddress, setLookupAddress] = useState(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current++; }, []);
  const pickPlace = useCallback((point: { lat: number; lng: number }, address: string) => {
    requestId.current++;
    setLocating(false);
    setSource('manual');
    setLookupFailed(false);
    form.setValue('latitude', point.lat, { shouldValidate: true });
    form.setValue('longitude', point.lng, { shouldValidate: true });
    form.setValue('locationText', address.slice(0, 240), { shouldValidate: true });
  }, [form]);

  const requestBrowserGPS = () => {
    const consent = form.getValues('gpsConsentGranted');
    if (!consent) {
      setError('Please tick the GPS location consent checkbox before accessing browser location.');
      return;
    }
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      return;
    }
    if (source !== 'live') form.resetField('locationText');
    setSource('live');
    setLocating(true);
    const id = ++requestId.current;
    setLookupFailed(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (id !== requestId.current || !form.getValues('gpsConsentGranted')) return;
        setLocating(false);
        form.setValue('latitude', Number(pos.coords.latitude.toFixed(5)));
        form.setValue('longitude', Number(pos.coords.longitude.toFixed(5)));
        setError(null);
        if (maps && lookupAddress && !form.getValues('locationText')) {
          const location = { lat: form.getValues('latitude'), lng: form.getValues('longitude') };
          new maps.Geocoder().geocode({ location }).then(({ results }) => {
            if (id !== requestId.current || form.getValues('locationText')) return;
            const address = results[0]?.formatted_address;
            if (address) form.setValue('locationText', address.slice(0, 240), { shouldValidate: true });
            else setLookupFailed(true);
          }).catch(() => { if (id === requestId.current) setLookupFailed(true); });
        }
      },
      () => {
        if (id !== requestId.current) return;
        setLocating(false);
        setError('Unable to retrieve GPS coordinates. You may enter coordinates manually.');
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const editCoordinates = () => {
    requestId.current++;
    setLocating(false);
    setSource('manual');
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setPhoto(null);
      return;
    }
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      setError('Unsupported photo format. Only JPEG, PNG, and WEBP images are allowed.');
      e.target.value = '';
      setPhoto(null);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Supporting photo exceeds the 5 MB size limit.');
      e.target.value = '';
      setPhoto(null);
      return;
    }
    setError(null);
    setPhoto(file);
  };

  const onSubmit = async (values: ReportFormValues) => {
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      Object.entries(values).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') fd.append(k, String(v));
      });
      if (photo) fd.append('photo', photo);

      const res = await api.post('/reports', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setConfirmation(res.data.data);
      requestId.current++;
      setLookupAddress(false);
      setLookupFailed(false);
      setSource('live');
      setLocating(false);
      form.reset();
      setPhoto(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadData();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not submit citizen report.'));
    } finally {
      setSubmitting(false);
    }
  };

  const filteredReports = reports.filter((r) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      r.reportId.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      (r.drainCode || '').toLowerCase().includes(q) ||
      r.locationText.toLowerCase().includes(q)
    );
  });

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackId.trim()) return;
    setTrackError(null);
    setTrackedReport(null);
    try {
      const res = await api.get(`/reports/track/${trackId.trim().toUpperCase()}`);
      setTrackedReport(res.data.data);
    } catch (err) {
      setTrackError(getApiErrorMessage(err, 'Report ID not found.'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Citizen Reporting & Status Tracking"
        subtitle="Submit localised waterlogging, overflow, or drain debris observations directly into municipal triage."
      />

      <div className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-[#102A43]">
        <Shield className="h-4 w-4 shrink-0 text-[#0D9488] mt-0.5" />
        <span>
          <strong>Privacy Protection:</strong> Personal reporter contact details and account IDs are never exposed
          in public report views. Browser GPS is accessed only after explicit consent.
        </span>
      </div>

      {error && <ErrorBanner message={error} />}

      {confirmation && (
        <div className="rounded-xl border border-[#16A36A]/40 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-[#16A36A] shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-950">
              <div className="font-bold text-sm">Report Submitted Successfully!</div>
              <p className="mt-0.5">
                Tracking ID:{' '}
                <strong className="font-mono text-sm text-[#102A43]">{confirmation.reportId}</strong> &middot;
                Status: <strong>{confirmation.status}</strong>. Save this ID to track municipal verification progress.
              </p>
            </div>
          </div>
          <button
            onClick={() => setConfirmation(null)}
            className="dc-btn-secondary py-1 px-3 text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Submission Form */}
        <form onSubmit={form.handleSubmit(onSubmit)} className="dc-card p-5 lg:col-span-7 space-y-4">
          <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#1769AA]" /> Submit New Drainage Report
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="dc-label" htmlFor="cr-title">Report Title</label>
              <input
                id="cr-title"
                className="dc-input"
                placeholder="e.g., Standing rainwater pooling near main road culvert"
                {...form.register('title')}
              />
              {form.formState.errors.title && (
                <p className="mt-1 text-xs text-[#DC4545]">{form.formState.errors.title.message}</p>
              )}
            </div>

            <div>
              <label className="dc-label" htmlFor="cr-category">Report Category</label>
              <select id="cr-category" className="dc-input" {...form.register('category')}>
                <option value="WATERLOGGING">Waterlogging</option>
                <option value="VISIBLE_OVERFLOW">Visible Drain Overflow</option>
                <option value="VISIBLE_DEBRIS">Visible Debris</option>
                <option value="SUSPECTED_OBSTRUCTION">Suspected Drainage Obstruction</option>
                <option value="DAMAGED_INFRASTRUCTURE">Damaged Drainage Infrastructure</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div>
              <label className="dc-label" htmlFor="cr-drain">Nearest Monitored Drain (Optional)</label>
              <select id="cr-drain" className="dc-input" {...form.register('drainCode')}>
                <option value="">-- Select Drain if Known --</option>
                {drains.map((d) => (
                  <option key={d.drainId} value={d.drainId}>
                    {d.drainId} — {d.zone}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <div className="mb-3">
                <IndiaLocation manual={source === 'manual'}
                  live={source === 'live'}
                  status={source === 'live' ? (locating ? 'Finding your location…' : !consent ? 'Tick GPS consent below to locate automatically.' : '') :
                    source === 'city' ? 'City centre selected. Refine the coordinates for the incident.' : ''}
                  onPick={city => {
                    requestId.current++;
                    setError(null);
                    setLocating(false);
                    setLookupFailed(false);
                    if (city) {
                      pickPlace({ lat: city[1], lng: city[2] }, city[0]);
                      setSource('city');
                      form.setValue('gpsConsentGranted', false);
                    } else {
                      setSource('live');
                      form.resetField('locationText');
                      form.resetField('latitude');
                      form.resetField('longitude');
                      if (consent) requestBrowserGPS();
                    }
                  }} />
              </div>
              {maps && <div className="mb-3"><PlaceSearch maps={maps} onPick={pickPlace} /></div>}
              <label className="dc-label" htmlFor="cr-loc">Location / Landmark Description</label>
              <input
                id="cr-loc"
                className="dc-input"
                placeholder="Street name, intersection, or nearby landmark"
                {...form.register('locationText')}
              />
              {form.formState.errors.locationText && (
                <p className="mt-1 text-xs text-[#DC4545]">{form.formState.errors.locationText.message}</p>
              )}
            </div>

            <div>
              <label className="dc-label" htmlFor="cr-lat">Latitude</label>
              <input id="cr-lat" type="number" step="any" className="dc-input font-mono" {...form.register('latitude', { valueAsNumber: true, onChange: editCoordinates })} />
            </div>
            <div>
              <label className="dc-label" htmlFor="cr-lng">Longitude</label>
              <input id="cr-lng" type="number" step="any" className="dc-input font-mono" {...form.register('longitude', { valueAsNumber: true, onChange: editCoordinates })} />
            </div>
          </div>

          {maps && (
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" disabled={locating} checked={lookupAddress} onChange={event => {
                if (!locating) requestId.current++;
                setLookupAddress(event.target.checked);
                setLookupFailed(false);
              }} />
              Send GPS coordinates to Google to fill an empty location description.
            </label>
          )}
          {lookupFailed && <p role="status" className="text-xs text-red-700">Address unavailable. Enter a landmark manually.</p>}
          {(form.formState.errors.latitude || form.formState.errors.longitude) && (
            <p role="alert" className="text-xs text-red-700">Choose a city, use GPS, or enter valid latitude and longitude.</p>
          )}
          {/* Explicit GPS Consent */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
            <label htmlFor="cr-consent" className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                id="cr-consent"
                type="checkbox"
                className="rounded border-slate-300 text-[#1769AA]"
                {...form.register('gpsConsentGranted', { onChange: event => {
                  requestId.current++;
                  setLocating(false);
                  if (event.target.checked && source === 'live') requestBrowserGPS();
                } })}
              />
              I consent to share my browser GPS coordinates for this drainage report.
            </label>
            <button type="button" disabled={locating} onClick={requestBrowserGPS} className="dc-btn-secondary py-1 px-2.5 text-xs">
              <LocateFixed className="h-3.5 w-3.5" /> Use My GPS
            </button>
          </div>

          <div>
            <label className="dc-label" htmlFor="cr-desc">Observation Details</label>
            <textarea
              id="cr-desc"
              rows={3}
              className="dc-input"
              placeholder="Describe water depth estimate, duration, visible litter, or traffic impact..."
              {...form.register('description')}
            />
            {form.formState.errors.description && (
              <p className="mt-1 text-xs text-[#DC4545]">{form.formState.errors.description.message}</p>
            )}
          </div>

          <div>
            <label className="dc-label" htmlFor="cr-photo">Supporting Photo (Optional &middot; Camera or Gallery)</label>
            <input
              ref={fileInputRef}
              id="cr-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={handlePhotoChange}
              className="dc-input text-xs file:mr-3 file:rounded file:border-0 file:bg-[#1769AA]/10 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#1769AA]"
            />
          </div>

          <button type="submit" disabled={submitting || locating} className="dc-btn-primary w-full py-2.5">
            <Send className="h-4 w-4" /> {submitting ? 'Submitting Report...' : 'Submit Citizen Report'}
          </button>
        </form>

        {/* Right: Report Tracker + Recent Public Reports */}
        <div className="lg:col-span-5 space-y-5">
          <div className="dc-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
              <Search className="h-4 w-4 text-[#1769AA]" /> Track Report by ID
            </h2>
            <form onSubmit={handleTrack} className="flex gap-2">
              <input
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                placeholder="e.g. REP-DEMO-0001"
                className="dc-input font-mono text-xs"
              />
              <button type="submit" className="dc-btn-secondary text-xs shrink-0">
                Track
              </button>
            </form>
            {trackError && <p className="text-xs text-[#DC4545]">{trackError}</p>}
            {trackedReport && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[#1769AA]">{trackedReport.reportId}</span>
                  <StatusBadge status={trackedReport.status} />
                </div>
                <div className="font-semibold text-[#102A43]">{trackedReport.title}</div>
                <div className="text-slate-600">{trackedReport.locationText}</div>
                {trackedReport.photoUrl && (
                  <img
                    src={trackedReport.photoUrl}
                    alt={`Evidence for ${trackedReport.reportId}`}
                    className="h-24 w-32 rounded object-cover border border-slate-200"
                  />
                )}
                <div className="text-[11px] text-slate-500">
                  Submitted {new Date(trackedReport.createdAt).toLocaleString()}
                </div>
              </div>
            )}
          </div>

          <div className="dc-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#102A43]">Recent Community Reports (Privacy-Safe)</h2>
            {loading ? (
              <LoadingState message="Loading reports..." />
            ) : filteredReports.length === 0 ? (
              <EmptyState title="No reports found" description="Submitted community observations will appear here." />
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                {filteredReports.map((r) => (
                  <div key={r._id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#1769AA]">{r.reportId}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="font-semibold text-[#102A43]">{r.title}</div>
                    <p className="text-slate-600 line-clamp-2">{r.description}</p>
                    {r.photoUrl && (
                      <img
                        src={r.photoUrl}
                        alt={`Photo for ${r.reportId}`}
                        className="h-16 w-24 rounded object-cover border border-slate-200"
                      />
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span>{r.category.replace(/_/g, ' ')} &middot; {r.drainCode || 'Unlinked'}</span>
                      <ProvenanceBadge provenance={r.provenance} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
