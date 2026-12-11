import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Camera, Upload, AlertTriangle, CheckCircle2, XCircle, ShieldAlert, Image as ImageIcon } from 'lucide-react';
import { api, getApiErrorMessage } from '../services/api';
import { useDataMode } from '../contexts/DataModeContext';
import { useAuth } from '../contexts/AuthContext';
import { DrainAsset, ImageInspectionItem } from '../types';
import { PageHeader, LoadingState, ErrorBanner, EmptyState } from '../components/common/StateBlocks';
import { ProvenanceBadge, StatusBadge } from '../components/common/Badges';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export function ImageInspectionPage() {
  const { dataMode, globalSearch } = useDataMode();
  const { hasRole } = useAuth();
  const canVerify = hasRole('SUPER_ADMIN', 'MUNICIPAL_ADMIN', 'FIELD_OFFICER', 'TECHNICAL_OPERATOR');

  const [inspections, setInspections] = useState<ImageInspectionItem[]>([]);
  const [drains, setDrains] = useState<DrainAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [drainCode, setDrainCode] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<ImageInspectionItem | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [inspRes, drainRes] = await Promise.all([
        api.get('/ai/image-inspection', { params: { dataMode } }),
        api.get('/drains', { params: { dataMode } }),
      ]);
      setInspections(inspRes.data.data || []);
      setDrains(drainRes.data.data || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load image inspection history.'));
    } finally {
      setLoading(false);
    }
  }, [dataMode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Unsupported file type. Please upload a JPEG, PNG, or WEBP drainage photograph.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('File exceeds 5 MB upload limit. Please select a smaller image.');
      e.target.value = '';
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError('Please select a drainage photograph first.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('image', selectedFile);
      if (drainCode) formData.append('drainCode', drainCode);

      const res = await api.post('/ai/image-inspection', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setLatestResult(res.data.data);
      setSelectedFile(null);
      setPreviewUrl(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadData();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Image inspection failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleVerify = async (id: string, status: 'CONFIRMED' | 'REJECTED') => {
    setVerifyingId(id);
    setError(null);
    try {
      await api.patch(`/ai/image-inspection/${id}/verify`, {
        manualVerificationStatus: status,
        verificationNote: `Manually ${status.toLowerCase()} via inspection workbench`,
      });
      await loadData();
      if (latestResult?._id === id) {
        setLatestResult((prev) => (prev ? { ...prev, manualVerificationStatus: status } : null));
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save manual verification.'));
    } finally {
      setVerifyingId(null);
    }
  };

  const filteredInspections = inspections.filter((item) => {
    if (!globalSearch.trim()) return true;
    const q = globalSearch.toLowerCase();
    return (
      item.inspectionId.toLowerCase().includes(q) ||
      (item.drainCode || '').toLowerCase().includes(q) ||
      item.predictedLabel.toLowerCase().includes(q) ||
      item.originalFilename.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Drainage Image Inspection"
        subtitle="Computer-vision-assisted surface inspection with OpenCV preprocessing, transparent simulated mode, and manual officer verification."
      />

      {/* Scientific Honesty & Evidence Caveat Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
        <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
        <div>
          <strong>Inference Transparency &amp; Caveat:</strong> Unless an evaluated deep-learning model is
          configured via <code className="font-mono">VISION_MODEL_PATH</code>, outputs are produced by our
          OpenCV heuristic demo adapter and explicitly tagged{' '}
          <span className="rounded bg-amber-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
            SIMULATED CLASSIFICATION
          </span>
          . Visible surface debris or standing water is <strong>never</strong> automatic proof of underground
          blockage.
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Upload + Result Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleAnalyze} className="dc-card p-5 lg:col-span-5 space-y-4">
          <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
            <Camera className="h-4 w-4 text-[#1769AA]" /> Upload Drainage Photograph
          </h2>

          <div>
            <label className="dc-label" htmlFor="insp-drain">
              Associated Drainage Asset (Optional)
            </label>
            <select
              id="insp-drain"
              value={drainCode}
              onChange={(e) => setDrainCode(e.target.value)}
              className="dc-input text-xs"
            >
              <option value="">-- Unlinked / General Field Photo --</option>
              {drains.map((d) => (
                <option key={d.drainId} value={d.drainId}>
                  {d.drainId} — {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="dc-label" htmlFor="insp-file">
              Image File (JPEG, PNG, WEBP &middot; Max 5 MB)
            </label>
            <label
              htmlFor="insp-file"
              className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center cursor-pointer hover:border-[#1769AA] hover:bg-sky-50/30 transition-colors"
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Upload preview"
                  className="max-h-48 rounded-lg object-contain shadow-sm"
                />
              ) : (
                <>
                  <Upload className="h-7 w-7 text-[#1769AA]" />
                  <span className="mt-2 text-xs font-semibold text-[#102A43]">
                    Choose from gallery or capture via phone camera
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500">PNG, JPG, WEBP up to 5 MB</span>
                </>
              )}
              <input
                ref={fileInputRef}
                id="insp-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {selectedFile && (
              <p className="mt-1.5 text-[11px] text-slate-600 font-mono">
                Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>

          <button type="submit" disabled={!selectedFile || uploading} className="dc-btn-primary w-full">
            {uploading ? 'Running OpenCV & Vision Adapter...' : 'Analyse Drainage Image'}
          </button>
        </form>

        {/* Latest Analysis Output */}
        <div className="dc-card p-5 lg:col-span-7 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#102A43] flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-[#0D9488]" /> Latest Inspection Analysis
            </h2>
            {!latestResult ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Upload a drainage photograph to inspect OpenCV preprocessing metrics and simulated/configured classification output.
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#1769AA]">{latestResult.inspectionId}</span>
                  <span className="rounded bg-amber-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                    {latestResult.inferenceModeLabel}
                  </span>
                  <StatusBadge status={latestResult.manualVerificationStatus} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">Classification Label</div>
                    <div className="mt-1 text-base font-bold text-[#102A43]">{latestResult.predictedLabel}</div>
                    <div className="mt-0.5 font-mono text-xs text-slate-600">
                      Confidence:{' '}
                      {latestResult.confidence !== null
                        ? `${(latestResult.confidence * 100).toFixed(1)}% (heuristic/adapter)`
                        : 'Not applicable'}
                    </div>
                  </div>
                  {latestResult.preprocessingMetrics && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono text-[11px] text-slate-700 space-y-0.5">
                      <div className="font-sans text-[10px] font-semibold uppercase text-slate-500 mb-1">
                        OpenCV Metrics
                      </div>
                      <div>
                        Resolution: {latestResult.preprocessingMetrics.width}x{latestResult.preprocessingMetrics.height}
                      </div>
                      <div>Brightness: {latestResult.preprocessingMetrics.meanBrightness}</div>
                      <div>Water Surface Idx: {latestResult.preprocessingMetrics.waterSurfaceIndex}</div>
                      <div>Debris Texture Idx: {latestResult.preprocessingMetrics.debrisTextureIndex}</div>
                    </div>
                  )}
                </div>

                <p className="text-xs text-slate-700 leading-relaxed">{latestResult.explanation}</p>
                <div className="flex items-start gap-2 rounded-lg bg-red-50/70 border border-red-200 p-3 text-[11px] text-red-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC4545]" />
                  <span>{latestResult.caveat}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Inspection History */}
      <div className="dc-card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-bold text-[#102A43]">Inspection History &amp; Manual Verification</h2>
        </div>
        {loading ? (
          <LoadingState message="Loading inspection records..." />
        ) : filteredInspections.length === 0 ? (
          <EmptyState
            title="No image inspections yet"
            description="Upload a drainage photograph above to start building visual evidence records."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">ID &amp; File</th>
                  <th className="px-4 py-3">Drain</th>
                  <th className="px-4 py-3">Classification &amp; Mode</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Provenance</th>
                  {canVerify && <th className="px-4 py-3">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInspections.map((item) => (
                  <tr key={item._id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.originalFilename}
                            className="h-10 w-12 rounded object-cover border border-slate-200 shrink-0"
                          />
                        )}
                        <div>
                          <div className="font-mono font-bold text-[#102A43]">{item.inspectionId}</div>
                          <div className="text-[11px] text-slate-500">{item.originalFilename}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#1769AA]">{item.drainCode || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#102A43]">{item.predictedLabel}</div>
                      <div className="text-[10px] font-mono text-amber-800">{item.inferenceModeLabel}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={item.manualVerificationStatus} />
                    </td>
                    <td className="px-4 py-3">
                      <ProvenanceBadge provenance={item.provenance} />
                    </td>
                    {canVerify && (
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={verifyingId === item._id || item.manualVerificationStatus === 'CONFIRMED'}
                            onClick={() => handleVerify(item._id, 'CONFIRMED')}
                            className="inline-flex items-center gap-1 rounded bg-[#16A36A]/10 px-2 py-1 text-[11px] font-semibold text-[#127D52] hover:bg-[#16A36A]/20 disabled:opacity-45"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Confirm
                          </button>
                          <button
                            type="button"
                            disabled={verifyingId === item._id || item.manualVerificationStatus === 'REJECTED'}
                            onClick={() => handleVerify(item._id, 'REJECTED')}
                            className="inline-flex items-center gap-1 rounded bg-[#DC4545]/10 px-2 py-1 text-[11px] font-semibold text-[#B42323] hover:bg-[#DC4545]/20 disabled:opacity-45"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
