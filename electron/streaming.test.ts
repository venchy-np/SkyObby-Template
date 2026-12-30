import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STREAM_CONFIG,
  buildFfmpegStreamArgs,
  buildRtmpTarget,
  getOutputDimensions,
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

test('buildFfmpegStreamArgs uses image2pipe low-latency probe flags, -fps_mode cfr on FFmpeg 6+, and flvflags', () => {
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
    'rtmp://a.rtmp.youtube.com/live2/test-key',
    7,
  );
  assert.ok(args.includes('image2pipe'));
  assert.ok(args.includes('pipe:0'));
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
  assert.ok(args.includes('-flvflags'));
  assert.ok(args.includes('no_duration_filesize'));
  assert.ok(args.includes('-tune'));
  assert.ok(args.includes('zerolatency'));
  assert.ok(args.includes('ultrafast'));
  assert.equal(args.includes('-shortest'), false);
  assert.equal(args.at(-1), 'rtmp://a.rtmp.youtube.com/live2/test-key');

  const legacyArgs = buildFfmpegStreamArgs(DEFAULT_STREAM_CONFIG, 'rtmp://a.rtmp.youtube.com/live2/k', 4);
  assert.ok(legacyArgs.includes('-vsync'));
});
