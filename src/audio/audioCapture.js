/**
 * Audio Capture Module - Renderer Process
 * Captures system audio, downsamples to 16kHz mono PCM, chunks and sends via IPC
 */

class AudioCapture {
  constructor() {
    this.mediaStream = null;
    this.audioContext = null;
    this.processor = null;
    this.isRecording = false;
    this.onChunk = null;
    this.onStateChange = null;
    this.onError = null;
    
    // Audio config
    this.targetSampleRate = 16000;
    this.chunkDurationMs = 200;
    this.bufferSize = 4096;
    
    // Accumulator for chunking
    this.audioBuffer = [];
    this.samplesPerChunk = Math.floor(this.targetSampleRate * (this.chunkDurationMs / 1000));
  }

  /**
   * Request system audio capture permission and start
   */
  async start() {
    try {
      this._setState('requesting');
      
      // Request system audio via getDisplayMedia
      this.mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: 1, height: 1 }, // Minimal video (required on some systems)
        audio: {
          channelCount: 1,
          sampleRate: 48000,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });

      // Check if audio track exists
      const audioTracks = this.mediaStream.getAudioTracks();
      if (audioTracks.length === 0) {
        throw new Error('No audio track available. Please select a source with audio.');
      }

      // Stop video track immediately (we only need audio)
      this.mediaStream.getVideoTracks().forEach(track => track.stop());

      // Setup audio processing
      await this._setupAudioProcessing();
      
      this.isRecording = true;
      this._setState('recording');
      
      // Handle track ending
      audioTracks[0].onended = () => this.stop();
      
      return true;
    } catch (error) {
      this._handleError(error);
      return false;
    }
  }

  /**
   * Stop audio capture
   */
  stop() {
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    
    if (this.audioContext) {
      this.audioContext.close();
      this.audioContext = null;
    }
    
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(track => track.stop());
      this.mediaStream = null;
    }
    
    // Flush remaining buffer
    if (this.audioBuffer.length > 0) {
      this._sendChunk(this.audioBuffer);
      this.audioBuffer = [];
    }
    
    this.isRecording = false;
    this._setState('stopped');
  }

  /**
   * Setup Web Audio API processing pipeline
   */
  async _setupAudioProcessing() {
    this.audioContext = new AudioContext({ sampleRate: 48000 });
    const source = this.audioContext.createMediaStreamSource(this.mediaStream);
    
    // Use ScriptProcessor for chunking (AudioWorklet alternative below)
    this.processor = this.audioContext.createScriptProcessor(this.bufferSize, 1, 1);
    
    this.processor.onaudioprocess = (event) => {
      if (!this.isRecording) return;
      
      const inputData = event.inputBuffer.getChannelData(0);
      
      // Downsample from 48kHz to 16kHz
      const downsampled = this._downsample(inputData, this.audioContext.sampleRate, this.targetSampleRate);
      
      // Add to buffer
      this.audioBuffer.push(...downsampled);
      
      // Send chunks when we have enough samples
      while (this.audioBuffer.length >= this.samplesPerChunk) {
        const chunk = this.audioBuffer.splice(0, this.samplesPerChunk);
        this._sendChunk(chunk);
      }
    };
    
    source.connect(this.processor);
    this.processor.connect(this.audioContext.destination);
  }

  /**
   * Downsample audio from source rate to target rate
   */
  _downsample(buffer, fromRate, toRate) {
    if (fromRate === toRate) return Array.from(buffer);
    
    const ratio = fromRate / toRate;
    const newLength = Math.floor(buffer.length / ratio);
    const result = new Array(newLength);
    
    for (let i = 0; i < newLength; i++) {
      const srcIndex = Math.floor(i * ratio);
      result[i] = buffer[srcIndex];
    }
    
    return result;
  }

  /**
   * Convert float32 samples to Int16 PCM and send
   */
  _sendChunk(samples) {
    // Convert Float32 [-1, 1] to Int16 [-32768, 32767]
    const pcm16 = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    
    // Send as ArrayBuffer via IPC
    if (this.onChunk) {
      this.onChunk(pcm16.buffer);
    }
  }

  _setState(state) {
    if (this.onStateChange) {
      this.onStateChange(state);
    }
  }

  _handleError(error) {
    console.error('AudioCapture error:', error);
    this.stop();
    if (this.onError) {
      this.onError(error);
    }
  }
}

// Voice Activity Detection (optional enhancement)
class VoiceActivityDetector {
  constructor(threshold = 0.01, silenceMs = 500) {
    this.threshold = threshold;
    this.silenceMs = silenceMs;
    this.lastVoiceTime = 0;
    this.isSpeaking = false;
  }

  /**
   * Check if audio chunk contains voice
   */
  process(samples) {
    const rms = this._calculateRMS(samples);
    const now = Date.now();
    
    if (rms > this.threshold) {
      this.lastVoiceTime = now;
      this.isSpeaking = true;
      return true;
    }
    
    // Allow some silence before stopping
    if (now - this.lastVoiceTime < this.silenceMs) {
      return true;
    }
    
    this.isSpeaking = false;
    return false;
  }

  _calculateRMS(samples) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) {
      sum += samples[i] * samples[i];
    }
    return Math.sqrt(sum / samples.length);
  }
}

module.exports = { AudioCapture, VoiceActivityDetector };
