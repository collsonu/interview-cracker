/**
 * Audio Pipeline Handler - Main Process
 * Connects audio capture → STT → AI → response streaming
 * NOTE: IPC handlers are registered in main.js, not here
 */

const { StreamingSTT } = require('./streamingSTT');
const { StreamingAI } = require('./streamingAI');

class AudioPipelineHandler {
  constructor(mainWindow, options = {}) {
    this.mainWindow = mainWindow;
    this.options = options;
    
    // Initialize components
    this.stt = null;
    this.ai = null;
    this.isActive = false;
    
    // Transcript accumulator for sentence detection
    this.transcriptBuffer = '';
    this.lastTranscriptTime = 0;
    this.transcriptTimeout = null;
  }

  /**
   * Initialize STT and AI with API key
   */
  initialize(apiKey, provider = 'openai') {
    // Cleanup existing instances
    if (this.stt) {
      this.stt.removeAllListeners();
    }
    if (this.ai) {
      this.ai.removeAllListeners();
    }

    this.stt = new StreamingSTT({
      apiKey,
      provider,
      model: provider === 'openai' ? 'whisper-1' : 'whisper-large-v3',
      bufferDurationMs: 1500 // 1.5 second chunks for better accuracy
    });
    
    this.ai = new StreamingAI({
      apiKey,
      provider,
      model: provider === 'openai' ? 'gpt-4o-mini' : 'llama-3.1-8b-instant',
      systemPrompt: this.options.systemPrompt || 
        'You are a helpful assistant. Provide concise, clear answers. Keep responses brief but informative.'
    });
    
    // STT events
    this.stt.on('transcript', (text) => this._handleTranscript(text));
    this.stt.on('error', (error) => this._sendToRenderer('audio-error', { type: 'stt', message: error.message }));
    
    // AI events
    this.ai.on('chunk', (chunk) => this._sendToRenderer('ai-chunk', chunk));
    this.ai.on('complete', (response) => this._sendToRenderer('ai-complete', response));
    this.ai.on('error', (error) => this._sendToRenderer('audio-error', { type: 'ai', message: error.message }));
  }

  /**
   * Handle incoming transcript from STT
   */
  _handleTranscript(text) {
    // Send partial transcript to UI
    this._sendToRenderer('transcript-partial', text);
    
    // Accumulate transcript
    this.transcriptBuffer += ' ' + text;
    this.lastTranscriptTime = Date.now();
    
    // Clear existing timeout
    if (this.transcriptTimeout) {
      clearTimeout(this.transcriptTimeout);
    }
    
    // Set timeout to process accumulated transcript
    // This creates natural sentence boundaries
    this.transcriptTimeout = setTimeout(() => {
      this._flushTranscriptBuffer();
    }, 1500); // Wait 1.5s of silence before sending to AI
  }

  /**
   * Flush transcript buffer and send to AI
   */
  async flushTranscriptBuffer() {
    const text = this.transcriptBuffer.trim();
    this.transcriptBuffer = '';
    
    if (text && this.ai && this.isActive) {
      this._sendToRenderer('transcript-final', text);
      
      try {
        await this.ai.streamResponse(text);
      } catch (error) {
        console.error('AI response error:', error);
      }
    }
  }

  // Alias for internal use
  _flushTranscriptBuffer() {
    return this.flushTranscriptBuffer();
  }

  /**
   * Send message to renderer
   */
  _sendToRenderer(channel, data) {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(channel, data);
    }
  }

  /**
   * Cleanup
   */
  destroy() {
    this.isActive = false;
    if (this.transcriptTimeout) {
      clearTimeout(this.transcriptTimeout);
    }
    if (this.ai) {
      this.ai.abort();
    }
  }
}

module.exports = { AudioPipelineHandler };
