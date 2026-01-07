const { contextBridge, ipcRenderer } = require('electron');

// Main app API
contextBridge.exposeInMainWorld('electronAPI', {
  openSensitivePanel: () => ipcRenderer.invoke('open-sensitive-panel'),
  chatWithAI: (message) => ipcRenderer.invoke('chat-with-ai', message),
  closeApp: () => ipcRenderer.invoke('close-app'),
  switchToNotes: () => ipcRenderer.invoke('switch-to-notes'),
  switchToChat: () => ipcRenderer.invoke('switch-to-chat'),
  switchToAudio: () => ipcRenderer.invoke('switch-to-audio'),
  getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources')
});

// Audio Pipeline API
contextBridge.exposeInMainWorld('audioAPI', {
  // Pipeline control
  startPipeline: (apiKey, provider = 'groq') => 
    ipcRenderer.invoke('audio-pipeline-start', { apiKey, provider }),
  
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
  
  // Event listeners for streaming responses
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
  
  // Cleanup listeners
  removeAllListeners: () => {
    ipcRenderer.removeAllListeners('transcript-partial');
    ipcRenderer.removeAllListeners('transcript-final');
    ipcRenderer.removeAllListeners('ai-chunk');
    ipcRenderer.removeAllListeners('ai-complete');
    ipcRenderer.removeAllListeners('audio-state');
    ipcRenderer.removeAllListeners('audio-error');
  }
});
