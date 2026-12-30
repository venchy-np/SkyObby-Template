import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STREAM_CONFIG,
  buildFfmpegStreamArgs,
  buildRtmpTarget,
  getOutputDimensions,
  isValidJpegFrame,
  resolveRtmpTargetWithDns,
  sanitizeStreamText,
} from './streaming';

test('DEFAULT_STREAM_CONFIG contains required streaming parameters', () => {
  assert.equal(DEFAULT_STREAM_CONFIG.youtubeRtmpUrl, 'rtmp://a.rtmp.youtube.com/live2');
  assert.equal(DEFAULT_STREAM_CONFIG.resolution, '1280x720');
  assert.equal(DEFAULT_STREAM_CONFIG.aspectRatio, '9:16');
  assert.equal(DEFAULT_STREAM_CONFIG.fps, 30);
  assert.equal(DEFAULT_STREAM_CONFIG.captureSource, 'gamewindow');
  assert.equal(DEFAULT_STREAM_CONFIG.cpuPreset, 'ultrafast');
  assert.equal(DEFAULT_STREAM_CONFIG.eventCooldownSeconds, 3);
  assert.equal(DEFAULT_STREAM_CONFIG.jumpBoostEnabled, true);
  assert.equal(DEFAULT_STREAM_CONFIG.shieldEnabled, true);
  assert.equal(DEFAULT_STREAM_CONFIG.flyEnabled, true);
});

test('getOutputDimensions computes even H.264 dimensions for 16:9, 9:16, and 1:1', () => {
  assert.deepEqual(getOutputDimensions('1280x720', '16:9'), { width: 1280, height: 720 });
  assert.deepEqual(getOutputDimensions('1280x720', '9:16'), { width: 720, height: 1280 });
  assert.deepEqual(getOutputDimensions('1920x1080', '9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(getOutputDimensions('1920x1080', '1:1'), { width: 1080, height: 1080 });
});

test('buildRtmpTarget trims trailing slashes cleanly', () => {
  assert.equal(
    buildRtmpTarget('rtmp://a.rtmp.youtube.com/live2///', ' abcd-1234 '),
    'rtmp://a.rtmp.youtube.com/live2/abcd-1234',
  );
});

test('sanitizeStreamText redacts the YouTube stream key from logs', () => {
  assert.equal(
    sanitizeStreamText('Failed pushing to rtmp://host/live2/secret-key-999', 'secret-key-999'),
    'Failed pushing to rtmp://host/live2/****',
  );
});

test('isValidJpegFrame verifies SOI/EOI markers and rejects truncated or empty buffers', () => {
  const valid = new Uint8Array(128);
  valid[0] = 0xff;
  valid[1] = 0xd8;
  valid[126] = 0xff;
  valid[127] = 0xd9;
  assert.equal(isValidJpegFrame(valid), true);

  const truncated = valid.slice(0, 127);
  assert.equal(isValidJpegFrame(truncated), false);

  const badHeader = new Uint8Array(valid);
  badHeader[0] = 0x00;
  assert.equal(isValidJpegFrame(badHeader), false);

  assert.equal(isValidJpegFrame(new Uint8Array(50)), false);
});

test('resolveRtmpTargetWithDns resolves rtmp:// hostnames to IPv4 with canonical rtmpTcUrl and skips rtmps://', async () => {
  const resolved = await resolveRtmpTargetWithDns(
    'rtmp://a.rtmp.youtube.com/live2/',
    'key-123',
    async () => '142.250.10.20',
  );
  assert.equal(resolved.targetUrl, 'rtmp://142.250.10.20:1935/live2/key-123');
  assert.equal(resolved.rtmpTcUrl, 'rtmp://a.rtmp.youtube.com/live2');
  assert.equal(resolved.resolvedIp, '142.250.10.20');
  assert.equal(resolved.originalHost, 'a.rtmp.youtube.com');

  const secure = await resolveRtmpTargetWithDns(
    'rtmps://a.rtmps.youtube.com/live2',
    'key-123',
    async () => '142.250.10.20',
  );
  assert.equal(secure.targetUrl, 'rtmps://a.rtmps.youtube.com/live2/key-123');
  assert.equal(secure.rtmpTcUrl, undefined);

  const directIp = await resolveRtmpTargetWithDns(
    'rtmp://142.250.10.20/live2',
    'key-123',
    async () => '1.2.3.4',
  );
  assert.equal(directIp.targetUrl, 'rtmp://142.250.10.20/live2/key-123');
  assert.equal(directIp.rtmpTcUrl, undefined);

  const failed = await resolveRtmpTargetWithDns(
    'rtmp://a.rtmp.youtube.com/live2',
    'key-123',
    async () => {
      throw new Error('offline');
    },
  );
  assert.equal(failed.targetUrl, 'rtmp://a.rtmp.youtube.com/live2/key-123');
  assert.equal(failed.rtmpTcUrl, undefined);
});

test('buildFfmpegStreamArgs uses image2pipe low-latency flags, single-threaded decode, -fps_mode cfr, -flush_packets, and -rtmp_tcurl', () => {
  const args = buildFfmpegStreamArgs(
    {
      ...DEFAULT_STREAM_CONFIG,
      resolution: '1920x1080',
      aspectRatio: '9:16',
      captureSource: 'gamewindow',
      cpuPreset: 'ultrafast',
      fps: 30,
      videoBitrateKbps: 3000,
    },
    'rtmp://142.250.10.20:1935/live2/test-key',
    7,
    'rtmp://a.rtmp.youtube.com/live2',
  );
  assert.ok(args.includes('image2pipe'));
  assert.ok(args.includes('pipe:0'));
  assert.ok(args.includes('-threads'));
  assert.ok(args.includes('1'));
  assert.ok(args.includes('-probesize'));
  assert.ok(args.includes('-use_wallclock_as_timestamps'));
  assert.ok(args.includes('-thread_queue_size'));
  assert.ok(args.includes('64'));
  assert.ok(args.includes('-map'));
  assert.ok(args.includes('0:v:0'));
  assert.ok(args.includes('1:a:0'));
  assert.ok(args.includes('setpts=PTS-STARTPTS,scale=1080:1920,format=yuv420p'));
  assert.ok(args.includes('-fps_mode'));
  assert.ok(args.includes('cfr'));
  assert.ok(args.includes('-sc_threshold'));
  assert.ok(args.includes('-flush_packets'));
  assert.ok(args.includes('-rtmp_tcurl'));
  assert.ok(args.includes('rtmp://a.rtmp.youtube.com/live2'));
  assert.ok(args.includes('-flvflags'));
  assert.ok(args.includes('no_duration_filesize'));
  assert.ok(args.includes('-tune'));
  assert.ok(args.includes('zerolatency'));
  assert.ok(args.includes('ultrafast'));
  assert.equal(args.includes('-shortest'), false);
  assert.equal(args.at(-1), 'rtmp://142.250.10.20:1935/live2/test-key');

  const legacyArgs = buildFfmpegStreamArgs(DEFAULT_STREAM_CONFIG, 'rtmp://a.rtmp.youtube.com/live2/k', 4);
  assert.ok(legacyArgs.includes('-vsync'));
  assert.equal(legacyArgs.includes('-rtmp_tcurl'), false);
});

test('buildFfmpegStreamArgs loops MP3 BGM with volume filter when enabled and falls back to anullsrc when muted or 0%', () => {
  const withBgm = buildFfmpegStreamArgs(
    {
      ...DEFAULT_STREAM_CONFIG,
      audioEnabled: true,
      gameVolume: 65,
    },
    'rtmp://a.rtmp.youtube.com/live2/k',
    7,
    undefined,
    '/tmp/custom-track.mp3',
  );
  assert.ok(withBgm.includes('-stream_loop'));
  assert.ok(withBgm.includes('/tmp/custom-track.mp3'));
  assert.ok(withBgm.includes('-af'));
  assert.ok(withBgm.includes('aresample=async=1,volume=0.65'));
  assert.equal(withBgm.includes('anullsrc=channel_layout=stereo:sample_rate=44100'), false);

  const mutedArgs = buildFfmpegStreamArgs(
    {
      ...DEFAULT_STREAM_CONFIG,
      audioEnabled: false,
      gameVolume: 80,
    },
    'rtmp://a.rtmp.youtube.com/live2/k',
    7,
    undefined,
    '/tmp/custom-track.mp3',
  );
  assert.ok(mutedArgs.includes('anullsrc=channel_layout=stereo:sample_rate=44100'));
  assert.equal(mutedArgs.includes('/tmp/custom-track.mp3'), false);

  const zeroVolArgs = buildFfmpegStreamArgs(
    {
      ...DEFAULT_STREAM_CONFIG,
      audioEnabled: true,
      gameVolume: 0,
    },
    'rtmp://a.rtmp.youtube.com/live2/k',
    7,
    undefined,
    '/tmp/custom-track.mp3',
  );
  assert.ok(zeroVolArgs.includes('anullsrc=channel_layout=stereo:sample_rate=44100'));
});
