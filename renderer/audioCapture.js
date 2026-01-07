/**
 * Audio Capture Module - System Audio Capture
 * Attempts multiple methods to capture system audio on Windows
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
    this.chunkDurationMs = 300;
    this.bufferSize = 4096;
    
    // Accumulator
    this.audioBuffer = [];
    this.samplesPerChunk = Math.floor(this.targetSampleRate * (this.chunkDurationMs / 1000));
    
    // VAD
    this.vadThreshold = 0.005;
    this.silenceTimeout = 2000;
    this.lastVoiceTime = 0;
    this.isSpeaking = false;
    this.silentChunksCount = 0;
    this.maxSilentChunks = 15;
  }

  /**
   * Start system audio capture
   */
  async start() {
    try {
      this._setState('requesting');
      
      // Try methods in order of preference
      let stream = null;
      let method = '';
      
      // Method 1: Try to find Stereo Mix or system audio device
      stream = await this._trySystemAudioDevice();
      if (stream) {
        method = 'Stereo Mix';
      }
      
      // Method 2: Try getDisplayMedia with audio
      if (!stream) {
        stream = await this._tryDisplayMedia();
        if (stream) {
          method = 'Display Media';
        }
      }
      
      // Method 3: Fallback to default microphone
      if (!stream) {
        stream = await this._tryMicrophone();
        if (stream) {
          method = 'Microphone';
        }
      }
      
      if (!stream) {
        throw new Error('Could not capture any audio source');
      }
      
      this.mediaStream = stream;
      
      const audioTracks = this.mediaStream.getAudioTracks();
      console.log(`Capturing via ${method}:`, audioTracks[0]?.label);

      await this._setupAudioProcessing();
      
      this.isRecording = true;
      this.lastVoiceTime = Date.now();
      this._setState('recording');
      
      if (audioTracks[0]) {
        audioTracks[0].onended = () => {
          try { this.stop(); } catch (e) {}
        };
      }
      
      return true;
    } catch (error) {
      console.error('Audio capture error:', error);
      this._handleError(error);
      return false;
    }
  }

  /**
   * Try to capture from Stereo Mix or virtual audio device
   */
  async _trySystemAudioDevice() {
    try {
      // First enumerate devices to find system audio
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = devices.filter(d => d.kind === 'audioinput');
      
      console.log('Available audio inputs:');
      audioInputs.forEach(d => console.log(' -', d.label, d.deviceId));
      
      // Look for system audio devices
      const systemAudioKeywords = [
        'stereo mix',
        'what u hear', 
        'wave out',
        'loopback',
        'cable output',
        'virtual',
        'voicemeeter'
      ];
      
      const systemDevice = audioInputs.find(d => {
        const label = d.label.toLowerCase();
        return systemAudioKeywords.some(keyword => label.includes(keyword));
      });
      
      if (systemDevice) {
        console.log('Found system audio device:', systemDevice.label);
        
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: systemDevice.deviceId },
            channelCount: 2,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          },
          video: false
        });
        
        return stream;
      }
      
      return null;
    } catch (error) {
      console.log('System audio device not available:', error.message);
      return null;
    }
  }

  /**
   * Try getDisplayMedia for tab/screen audio
   */
  async _tryDisplayMedia() {
    try {
      console.log('Trying getDisplayMedia...');
      
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          channelCount: 2,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        }
      });
      
      // Stop video track
      stream.getVideoTracks().forEach(track => track.stop());
      
      // Check if we got audio
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length > 0) {
        console.log('Got display media audio:', audioTracks[0].label);
        return stream;
      }
      
      // No audio track - clean up
      stream.getTracks().forEach(t => t.stop());
      return null;
    } catch (error) {
      console.log('Display media not available:', error.message);
      return null;
    }
  }

  /**
   * Fallback to microphone
   */
  async _tryMicrophone() {
    try {
      console.log('Falling back to microphone...');
      
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        video: false
      });
      
      return stream;
    } catch (error) {
      console.log('Microphone not available:', error.message);
      return null;
    }
  }

  /**
   * Stop audio capture
   */
  stop() {
    try {
      if (this.processor) {
        try { this.processor.disconnect(); } catch (e) {}
        this.processor = null;
      }
      
      if (this.audioContext) {
        try { this.audioContext.close(); } catch (e) {}
        this.audioContext = null;
      }
      
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach(track => {
          try { track.stop(); } catch (e) {}
        });
        this.mediaStream = null;
      }
      
      if (this.audioBuffer.length > 0 && this.isSpeaking) {
        try { this._sendChunk(this.audioBuffer); } catch (e) {}
      }
      this.audioBuffer = [];
      
      this.isRecording = false;
      this.isSpeaking = false;
      this._setState('stopped');
    } catch (error) {
      this.isRecording = false;
      this._setState('stopped');
    }
  }

  /**
   * Setup Web Audio API processing
   */
  async _setupAudioProcessing() {
    this.audioContext = new AudioContext();
    const source = this.audioContext.createMediaStreamSource(this.mediaStream);
    
    const channelCount = this.mediaStream.getAudioTracks()[0]?.getSettings()?.channelCount || 1;
    this.processor = this.audioContext.createScriptProcessor(this.bufferSize, channelCount, 1);
    
    this.processor.onaudioprocess = (event) => {
      try {
        if (!this.isRecording) return;
        
        // Merge channels to mono
        let inputData;
        if (event.inputBuffer.numberOfChannels > 1) {
          const left = event.inputBuffer.getChannelData(0);
          const right = event.inputBuffer.getChannelData(1);
          inputData = new Float32Array(left.length);
          for (let i = 0; i < left.length; i++) {
            inputData[i] = (left[i] + right[i]) / 2;
          }
        } else {
          inputData = event.inputBuffer.getChannelData(0);
        }
        
        // VAD
        const rms = this._calculateRMS(inputData);
        const hasVoice = rms > this.vadThreshold;
        
        if (hasVoice) {
          this.lastVoiceTime = Date.now();
          this.silentChunksCount = 0;
          if (!this.isSpeaking) {
            this.isSpeaking = true;
          }
        } else {
          this.silentChunksCount++;
        }
        
        const timeSinceVoice = Date.now() - this.lastVoiceTime;
        const shouldProcess = hasVoice || (this.isSpeaking && timeSinceVoice < this.silenceTimeout);
        
        if (shouldProcess) {
          const downsampled = this._downsample(inputData, this.audioContext.sampleRate, this.targetSampleRate);
          this.audioBuffer.push(...downsampled);
          
          while (this.audioBuffer.length >= this.samplesPerChunk) {
            const chunk = this.audioBuffer.splice(0, this.samplesPerChunk);
            this._sendChunk(chunk);
          }
        }
        
        if (this.silentChunksCount > this.maxSilentChunks && this.isSpeaking) {
          this.isSpeaking = false;
          if (this.audioBuffer.length > 0) {
            this._sendChunk(this.audioBuffer);
            this.audioBuffer = [];
          }
        }
      } catch (e) {}
    };
    
    source.connect(this.processor);
    this.processor.connect(this.audioContext.destination);
  }

  _calculateRMS(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) {
      sum += buffer[i] * buffer[i];
    }
    return Math.sqrt(sum / buffer.length);
  }

  _downsample(buffer, fromRate, toRate) {
    if (fromRate === toRate) return Array.from(buffer);
    const ratio = fromRate / toRate;
    const newLength = Math.floor(buffer.length / ratio);
    const result = new Array(newLength);
    for (let i = 0; i < newLength; i++) {
      result[i] = buffer[Math.floor(i * ratio)];
    }
    return result;
  }

  _sendChunk(samples) {
    try {
      const pcm16 = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      if (this.onChunk) {
        this.onChunk(pcm16.buffer);
      }
    } catch (e) {}
  }

  _setState(state) {
    try {
      if (this.onStateChange) this.onStateChange(state);
    } catch (e) {}
  }

  _handleError(error) {
    try {
      this.stop();
      if (this.onError) this.onError(error);
    } catch (e) {
      this.isRecording = false;
    }
  }
}

window.AudioCapture = AudioCapture;
