/**
 * Preload Script Extensions for Audio Pipeline
 * Exposes audio-related IPC methods to renderer
 */

const { contextBridge, ipcRenderer } = require('electron');

// Audio pipeline API to expose
const audioAPI = {
  // Start the audio processing pipeline
  startPipeline: (apiKey, provider = 'groq') => 
    ipcRenderer.invoke('audio-pipeline-start', { apiKey, provider }),
  
  // Stop the audio processing pipeline
  stopPipeline: () => 
    ipcRenderer.invoke('audio-pipeline-stop'),
  
  // Send audio chunk to main process
  sendAudioChunk: (arrayBuffer) => 
    ipcRenderer.send('audio-chunk', arrayBuffer),
  
  // Send text directly to AI (bypass STT)
  sendTextToAI: (text) => 
    ipcRenderer.invoke('send-text-to-ai', text),
  
  // Clear conversation history
  clearConversation: () => 
    ipcRenderer.invoke('clear-conversation'),
  
  // Event listeners
  onTranscriptPartial: (callback) => 
    ipcRenderer.on('transcript-partial', (_, data) => callback(data)),
  
  onTranscriptFinal: (callback) => 
    ipcRenderer.on('transcript-final', (_, data) => callback(data)),
  
  onAIChunk: (callback) => 
    ipcRenderer.on('ai-chunk', (_, data) => callback(data)),
  
  onAIComplete: (callback) => 
    ipcRenderer.on('ai-complete', (_, data) => callback(data)),
  
  onAudioState: (callback) => 
    ipcRenderer.on('audio-state', (_, data) => callback(data)),
  
  onAudioError: (callback) => 
    ipcRenderer.on('audio-error', (_, data) => callback(data)),
  
  // Remove listeners
  removeAllListeners: () => {
    ipcRenderer.removeAllListeners('transcript-partial');
    ipcRenderer.removeAllListeners('transcript-final');
    ipcRenderer.removeAllListeners('ai-chunk');
    ipcRenderer.removeAllListeners('ai-complete');
    ipcRenderer.removeAllListeners('audio-state');
    ipcRenderer.removeAllListeners('audio-error');
  }
};

module.exports = { audioAPI };
