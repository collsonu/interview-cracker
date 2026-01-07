/**
 * Audio Pipeline Module Index
 * Exports all audio-related modules for main process
 */

const { StreamingSTT } = require('./streamingSTT');
const { StreamingAI } = require('./streamingAI');
const { AudioPipelineHandler } = require('./ipcHandlers');

module.exports = {
  StreamingSTT,
  StreamingAI,
  AudioPipelineHandler
};
