/**
 * Streaming Speech-to-Text Module - Main Process
 * Handles real-time transcription using OpenAI Whisper or Groq
 */

const { EventEmitter } = require('events');

class StreamingSTT extends EventEmitter {
  constructor(options = {}) {
    super();
    this.apiKey = options.apiKey;
    this.provider = options.provider || 'openai'; // 'openai' or 'groq'
    this.model = options.model || 'whisper-1';
    this.language = options.language || 'en';
    
    // Buffer for accumulating audio before transcription
    this.audioBuffer = [];
    this.bufferDurationMs = options.bufferDurationMs || 1000; // 1 second chunks for API
    this.sampleRate = 16000;
    this.samplesPerBuffer = Math.floor(this.sampleRate * (this.bufferDurationMs / 1000));
    
    this.isProcessing = false;
    this.pendingTranscription = null;
  }

  /**
   * Add audio chunk to buffer
   */
  addAudioChunk(pcmBuffer) {
    const samples = new Int16Array(pcmBuffer);
    this.audioBuffer.push(...samples);
    
    // Process when we have enough audio
    if (this.audioBuffer.length >= this.samplesPerBuffer) {
      this._processBuffer();
    }
  }

  /**
   * Process accumulated audio buffer
   */
  async _processBuffer() {
    if (this.isProcessing) {
      return; // Skip if already processing
    }
    
    const samples = this.audioBuffer.splice(0, this.samplesPerBuffer);
    if (samples.length === 0) return;
    
    this.isProcessing = true;
    
    try {
      const wavBuffer = this._createWavBuffer(samples);
      const transcript = await this._transcribe(wavBuffer);
      
      if (transcript && transcript.trim()) {
        this.emit('transcript', transcript);
      }
    } catch (error) {
      this.emit('error', error);
    } finally {
      this.isProcessing = false;
      
      // Process any remaining buffer
      if (this.audioBuffer.length >= this.samplesPerBuffer) {
        this._processBuffer();
      }
    }
  }

  /**
   * Flush remaining audio
   */
  async flush() {
    if (this.audioBuffer.length > 0) {
      const samples = this.audioBuffer.splice(0);
      try {
        const wavBuffer = this._createWavBuffer(samples);
        const transcript = await this._transcribe(wavBuffer);
        if (transcript && transcript.trim()) {
          this.emit('transcript', transcript);
        }
      } catch (error) {
        this.emit('error', error);
      }
    }
  }

  /**
   * Create WAV file buffer from PCM samples
   */
  _createWavBuffer(samples) {
    const int16Array = new Int16Array(samples);
    const buffer = Buffer.alloc(44 + int16Array.length * 2);
    
    // WAV header
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + int16Array.length * 2, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16); // Subchunk1Size
    buffer.writeUInt16LE(1, 20);  // AudioFormat (PCM)
    buffer.writeUInt16LE(1, 22);  // NumChannels (mono)
    buffer.writeUInt32LE(this.sampleRate, 24); // SampleRate
    buffer.writeUInt32LE(this.sampleRate * 2, 28); // ByteRate
    buffer.writeUInt16LE(2, 32);  // BlockAlign
    buffer.writeUInt16LE(16, 34); // BitsPerSample
    buffer.write('data', 36);
    buffer.writeUInt32LE(int16Array.length * 2, 40);
    
    // Audio data
    for (let i = 0; i < int16Array.length; i++) {
      buffer.writeInt16LE(int16Array[i], 44 + i * 2);
    }
    
    return buffer;
  }

  /**
   * Send audio to transcription API
   */
  async _transcribe(wavBuffer) {
    const FormData = require('form-data');
    const fetch = require('node-fetch');
    
    const formData = new FormData();
    formData.append('file', wavBuffer, {
      filename: 'audio.wav',
      contentType: 'audio/wav'
    });
    formData.append('model', this.model);
    formData.append('language', this.language);
    formData.append('response_format', 'text');
    
    const baseUrl = this.provider === 'groq' 
      ? 'https://api.groq.com/openai/v1'
      : 'https://api.openai.com/v1';
    
    const response = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        ...formData.getHeaders()
      },
      body: formData
    });
    
    if (!response.ok) {
      const error = await response.text();
      throw new Error(`STT API error: ${response.status} - ${error}`);
    }
    
    return await response.text();
  }

  /**
   * Reset state
   */
  reset() {
    this.audioBuffer = [];
    this.isProcessing = false;
  }
}

module.exports = { StreamingSTT };
