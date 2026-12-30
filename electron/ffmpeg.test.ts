import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRemuxArgs,
  isAllowedMediaExtension,
  parseFfmpegVersion,
  validateRemuxRequest,
} from './ffmpeg';

test('isAllowedMediaExtension validates media input and output extensions', () => {
  assert.equal(isAllowedMediaExtension('/tmp/clip.webm', 'input'), true);
  assert.equal(isAllowedMediaExtension('/tmp/clip.mp4', 'output'), true);
  assert.equal(isAllowedMediaExtension('/tmp/script.sh', 'input'), false);
  assert.equal(isAllowedMediaExtension('/tmp/app.exe', 'output'), false);
});

test('validateRemuxRequest rejects relative paths, bad extensions, and bad presets', () => {
  assert.equal(
    validateRemuxRequest({
      inputPath: 'relative.webm',
      outputPath: '/tmp/out.mp4',
    }),
    'Input and output paths must be absolute paths.'
  );
  assert.equal(
    validateRemuxRequest({
      inputPath: '/tmp/in.txt',
      outputPath: '/tmp/out.mp4',
    }),
    'Unsupported input media extension.'
  );
  assert.equal(
    validateRemuxRequest({
      inputPath: '/tmp/in.webm',
      outputPath: '/tmp/out.mp4',
      preset: 'copy',
    }),
    null
  );
});

test('buildRemuxArgs builds safe copy and h264-shorts FFmpeg argument arrays', () => {
  const copyArgs = buildRemuxArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/out.mp4',
    preset: 'copy',
  });
  assert.deepEqual(copyArgs, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    '/tmp/in.webm',
    '-c',
    'copy',
    '-movflags',
    '+faststart',
    '/tmp/out.mp4',
  ]);

  const shortsArgs = buildRemuxArgs({
    inputPath: '/tmp/in.webm',
    outputPath: '/tmp/shorts.mp4',
    preset: 'h264-shorts',
  });
  assert.ok(shortsArgs.includes('libx264'));
  assert.ok(shortsArgs.includes('scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920'));
  assert.equal(shortsArgs.at(-1), '/tmp/shorts.mp4');
});

test('parseFfmpegVersion extracts version token from ffmpeg -version output', () => {
  const sample =
    'ffmpeg version 4.4.2-0ubuntu0.22.04.1+esm17 Copyright (c) 2000-2021 the FFmpeg developers\n';
  assert.equal(parseFfmpegVersion(sample), '4.4.2-0ubuntu0.22.04.1+esm17');
  assert.equal(parseFfmpegVersion(''), null);
});

test('resolveFfmpegBinary prefers system FFmpeg over missing bundled paths on Linux', async () => {
  const { resolveFfmpegBinary } = await import('./ffmpeg');
  const resolved = resolveFfmpegBinary('/nonexistent/resources', '/nonexistent/app', {
    preferSystemOnLinux: true,
  });
  // In this Linux container /usr/bin/ffmpeg is installed
  assert.equal(resolved.source, 'system');
  assert.ok(resolved.binaryPath && resolved.binaryPath.endsWith('ffmpeg'));
});
