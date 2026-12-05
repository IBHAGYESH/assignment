const { TextDecoder, TextEncoder } = require('node:util');
const { BroadcastChannel } = require('node:worker_threads');
const {
  ReadableStream,
  TransformStream,
  WritableStream
} = require('node:stream/web');

global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;
global.BroadcastChannel = BroadcastChannel;
global.ReadableStream = ReadableStream;
global.TransformStream = TransformStream;
global.WritableStream = WritableStream;
