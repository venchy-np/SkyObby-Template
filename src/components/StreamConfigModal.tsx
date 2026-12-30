import React, { useEffect, useState } from 'react';
import { Settings, Play, Square, Download, Upload, CheckCircle2, AlertCircle, X, Shield } from 'lucide-react';
import type { StreamConfig } from '../types/desktop';

const DEFAULT_CONFIG: StreamConfig = {
  ffmpegPath: '',
  youtubeRtmpUrl: 'rtmp://a.rtmp.youtube.com/live2',
  youtubeStreamKey: '',
  resolution: '1280x720',
  fps: 60,
  videoBitrateKbps: 4500,
  audioBitrateKbps: 160,
  gameVolume: 80,
  droneAttackEnabled: true,
  hoverBoardEnabled: true,
  jumpBoostMultiplier: 1.5,
};

interface StreamConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveAndRun: (config: StreamConfig) => void;
}

export function StreamConfigModal({ isOpen, onClose, onSaveAndRun }: StreamConfigModalProps) {
  const [config, setConfig] = useState<StreamConfig>(DEFAULT_CONFIG);
  const [ffmpegStatus, setFfmpegStatus] = useState<{ available: boolean; source: string; binaryPath: string | null; version: string | null }>({
    available: false,
    source: 'missing',
    binaryPath: null,
    version: null,
  });
  const [streamActive, setStreamActive] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusKind, setStatusKind] = useState<'info' | 'success' | 'error'>('info');

  useEffect(() => {
    if (!isOpen) return;

    if (window.desktopAPI) {
      window.desktopAPI.loadStreamConfig().then((loaded) => {
        if (loaded) setConfig({ ...DEFAULT_CONFIG, ...loaded });
      });
      window.desktopAPI.getFfmpegStatus().then((status) => {
        setFfmpegStatus(status);
        if (status.binaryPath && !config.ffmpegPath) {
          setConfig((prev) => ({ ...prev, ffmpegPath: status.binaryPath || '' }));
        }
      });
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (window.desktopAPI) {
      await window.desktopAPI.saveStreamConfig(config);
      setStatusKind('success');
      setStatusMessage('Configuration saved successfully.');
    } else {
      setStatusKind('success');
      setStatusMessage('Saved locally (Web browser mode).');
    }
  };

  const handleStartStream = async () => {
    setStatusMessage('Starting YouTube Live encoder...');
    setStatusKind('info');

    if (window.desktopAPI) {
      const res = await window.desktopAPI.startLivestream(config);
      if (res.ok) {
        setStreamActive(true);
        setStatusKind('success');
        setStatusMessage(res.message);
        onSaveAndRun(config);
      } else {
        setStreamActive(false);
        setStatusKind('error');
        setStatusMessage(res.message);
      }
    } else {
      setStreamActive(true);
      setStatusKind('success');
      setStatusMessage('Simulation livestream started in browser mode.');
      onSaveAndRun(config);
    }
  };

  const handleStopStream = async () => {
    if (window.desktopAPI) {
      const res = await window.desktopAPI.stopLivestream();
      setStreamActive(false);
      setStatusKind('info');
      setStatusMessage(res.message);
    } else {
      setStreamActive(false);
      setStatusKind('info');
      setStatusMessage('Simulation livestream stopped.');
    }
  };

  const handleBackup = async () => {
    if (window.desktopAPI) {
      const res = await window.desktopAPI.backupConfig();
      setStatusKind(res.ok ? 'success' : 'error');
      setStatusMessage(res.message);
    }
  };

  const handleRestore = async () => {
    if (window.desktopAPI) {
      const res = await window.desktopAPI.restoreConfig();
      if (res.ok && res.config) {
        setConfig({ ...DEFAULT_CONFIG, ...res.config });
      }
      setStatusKind(res.ok ? 'success' : 'error');
      setStatusMessage(res.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(12,32,68,0.65)] p-4 backdrop-blur-sm">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col rounded-3xl border-2 border-white/80 bg-slate-900 text-slate-100 shadow-[0_24px_70px_rgba(0,0,0,0.5)] overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold tracking-wide text-white">Stream & Game Configuration</h2>
              <p className="text-xs text-slate-400">FFmpeg Encoder, YouTube Live Chat, & Zorin Desktop Settings</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* FFmpeg Status Banner */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Shield className={`h-6 w-6 ${ffmpegStatus.available ? 'text-emerald-400' : 'text-amber-400'}`} />
              <div>
                <p className="text-sm font-bold">FFmpeg Encoder Status</p>
                <p className="text-xs text-slate-400">
                  {ffmpegStatus.available
                    ? `Detected (${ffmpegStatus.source}): ${ffmpegStatus.version || ffmpegStatus.binaryPath}`
                    : 'FFmpeg binary not detected in PATH. Bundled fallback or custom path required.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackup}
                className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition-colors cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Backup Config
              </button>
              <button
                type="button"
                onClick={handleRestore}
                className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Restore Config
              </button>
            </div>
          </div>

          {/* Form Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* YouTube RTMP URL */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">YouTube RTMP URL</label>
              <input
                type="text"
                value={config.youtubeRtmpUrl}
                onChange={(e) => setConfig({ ...config, youtubeRtmpUrl: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                placeholder="rtmp://a.rtmp.youtube.com/live2"
              />
            </div>

            {/* YouTube Stream Key */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">YouTube Stream Key</label>
              <input
                type="password"
                value={config.youtubeStreamKey}
                onChange={(e) => setConfig({ ...config, youtubeStreamKey: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
              />
            </div>

            {/* Custom FFmpeg Binary Path */}
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Custom FFmpeg Path (Optional)</label>
              <input
                type="text"
                value={config.ffmpegPath}
                onChange={(e) => setConfig({ ...config, ffmpegPath: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none font-mono text-xs"
                placeholder="/usr/bin/ffmpeg or leave blank for automatic resolution"
              />
            </div>

            {/* Stream Resolution */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Stream Resolution</label>
              <select
                value={config.resolution}
                onChange={(e) => setConfig({ ...config, resolution: e.target.value as any })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                <option value="1280x720">1280x720 (720p HD)</option>
                <option value="1920x1080">1920x1080 (1080p Full HD)</option>
                <option value="854x480">854x480 (480p SD)</option>
              </select>
            </div>

            {/* Stream FPS */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Stream Framerate (FPS)</label>
              <select
                value={config.fps}
                onChange={(e) => setConfig({ ...config, fps: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS (Recommended)</option>
              </select>
            </div>

            {/* Video Bitrate */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Video Bitrate (Kbps)</label>
              <input
                type="number"
                value={config.videoBitrateKbps}
                onChange={(e) => setConfig({ ...config, videoBitrateKbps: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                step={500}
                min={1000}
                max={15000}
              />
            </div>

            {/* Audio Bitrate */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Audio Bitrate (Kbps)</label>
              <select
                value={config.audioBitrateKbps}
                onChange={(e) => setConfig({ ...config, audioBitrateKbps: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                <option value={128}>128 Kbps</option>
                <option value={160}>160 Kbps (Standard)</option>
                <option value={192}>192 Kbps (High Quality)</option>
              </select>
            </div>

          </div>

          {/* Additional Features & Gameplay Adjustments */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">In-Game & Live Event Settings</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={config.droneAttackEnabled}
                  onChange={(e) => setConfig({ ...config, droneAttackEnabled: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
                />
                <span>Drone Attack Event</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={config.hoverBoardEnabled}
                  onChange={(e) => setConfig({ ...config, hoverBoardEnabled: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
                />
                <span>Hoverboard Mode</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  checked={config.jumpBoostMultiplier > 1.0}
                  onChange={(e) => setConfig({ ...config, jumpBoostMultiplier: e.target.checked ? 1.8 : 1.0 })}
                  className="rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500"
                />
                <span>Jump Boost</span>
              </label>
            </div>
          </div>

          {/* Status feedback message */}
          {statusMessage && (
            <div className={`flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-medium border ${
              statusKind === 'success'
                ? 'border-emerald-800/50 bg-emerald-950/50 text-emerald-300'
                : statusKind === 'error'
                ? 'border-rose-800/50 bg-rose-950/50 text-rose-300'
                : 'border-blue-800/50 bg-blue-950/50 text-blue-300'
            }`}>
              {statusKind === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />}
              <span>{statusMessage}</span>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/80 px-6 py-4">
          <button
            type="button"
            onClick={handleSave}
            className="cursor-pointer rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
          >
            Save Configuration
          </button>

          <div className="flex items-center gap-3">
            {streamActive ? (
              <button
                type="button"
                onClick={handleStopStream}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-rose-500 transition-colors"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop Stream
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartStream}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-emerald-500 transition-colors"
              >
                <Play className="h-4 w-4 fill-current" />
                Save & Run Stream
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-500 transition-colors"
            >
              Start Playing
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
