/**
 * Audio Pipeline UI Controller - Renderer Process
 */

class AudioPipelineUI {
  constructor(options = {}) {
    try {
      this.elements = {
        startBtn: document.getElementById(options.startBtnId || 'start-audio-btn'),
        stopBtn: document.getElementById(options.stopBtnId || 'stop-audio-btn'),
        statusIndicator: document.getElementById(options.statusId || 'audio-status'),
        transcriptContainer: document.getElementById(options.transcriptId || 'transcript-container'),
        aiResponseContainer: document.getElementById(options.aiResponseId || 'ai-response-container'),
        clearBtn: document.getElementById(options.clearBtnId || 'clear-conversation-btn')
      };
      
      this.audioCapture = null;
      this.isRecording = false;
      this.currentTranscript = '';
      this.currentAIResponse = '';
      
      this._setupEventListeners();
      this._setupIPCListeners();
    } catch (error) {
      console.error('AudioPipelineUI init error:', error);
    }
  }

  _setupEventListeners() {
    try {
      this.elements.startBtn?.addEventListener('click', () => this.startCapture());
      this.elements.stopBtn?.addEventListener('click', () => this.stopCapture());
      this.elements.clearBtn?.addEventListener('click', () => this.clearConversation());
      this._updateUI('idle');
    } catch (error) {
      console.error('Event listener setup error:', error);
    }
  }

  _setupIPCListeners() {
    try {
      if (!window.audioAPI) return;

      window.audioAPI.onTranscriptPartial((text) => {
        try { this._appendTranscript(text, 'partial'); } catch (e) {}
      });

      window.audioAPI.onTranscriptFinal((text) => {
        try { this._appendTranscript(text, 'final'); } catch (e) {}
      });

      window.audioAPI.onAIChunk((chunk) => {
        try { this._appendAIResponse(chunk); } catch (e) {}
      });

      window.audioAPI.onAIComplete((response) => {
        try { this._finalizeAIResponse(); } catch (e) {}
      });

      window.audioAPI.onAudioState((state) => {
        try { this._updateUI(state); } catch (e) {}
      });

      window.audioAPI.onAudioError((error) => {
        try { this._showError(error); } catch (e) {}
      });
    } catch (error) {
      console.error('IPC listener setup error:', error);
    }
  }

  async startCapture() {
    try {
      this._updateUI('requesting');
      
      this.audioCapture = new AudioCapture();
      
      this.audioCapture.onChunk = (buffer) => {
        try {
          if (window.audioAPI) {
            window.audioAPI.sendAudioChunk(buffer);
          }
        } catch (e) {}
      };
      
      this.audioCapture.onStateChange = (state) => {
        try {
          if (state === 'recording') {
            this.isRecording = true;
            this._updateUI('recording');
          } else if (state === 'stopped') {
            this.isRecording = false;
            this._updateUI('idle');
          }
        } catch (e) {}
      };
      
      this.audioCapture.onError = (error) => {
        try {
          this._showError({ type: 'capture', message: error.message });
          this._updateUI('idle');
        } catch (e) {}
      };
      
      const success = await this.audioCapture.start();
      
      if (!success) {
        this.audioCapture = null;
        this._updateUI('idle');
        return;
      }
      
      if (window.audioAPI) {
        try {
          await window.audioAPI.startPipeline(null, null);
        } catch (e) {
          console.error('Pipeline start error:', e);
        }
      }
      
    } catch (error) {
      console.error('Start capture error:', error);
      this._showError({ type: 'capture', message: error.message || 'Failed to start' });
      this._updateUI('idle');
      this.audioCapture = null;
    }
  }

  async stopCapture() {
    try {
      if (this.audioCapture) {
        try {
          this.audioCapture.stop();
        } catch (e) {}
        this.audioCapture = null;
      }
      
      if (window.audioAPI) {
        try {
          await window.audioAPI.stopPipeline();
        } catch (e) {}
      }
      
      this.isRecording = false;
      this._updateUI('idle');
    } catch (error) {
      console.error('Stop capture error:', error);
      this.isRecording = false;
      this._updateUI('idle');
    }
  }

  async clearConversation() {
    try {
      if (window.audioAPI) {
        try {
          await window.audioAPI.clearConversation();
        } catch (e) {}
      }
      
      this.currentTranscript = '';
      this.currentAIResponse = '';
      
      if (this.elements.transcriptContainer) {
        this.elements.transcriptContainer.innerHTML = '';
      }
      if (this.elements.aiResponseContainer) {
        this.elements.aiResponseContainer.innerHTML = '';
      }
    } catch (error) {
      console.error('Clear conversation error:', error);
    }
  }

  _appendTranscript(text, type) {
    try {
      if (!this.elements.transcriptContainer) return;
      
      if (type === 'partial') {
        let partialEl = this.elements.transcriptContainer.querySelector('.transcript-partial');
        if (!partialEl) {
          partialEl = document.createElement('span');
          partialEl.className = 'transcript-partial';
          this.elements.transcriptContainer.appendChild(partialEl);
        }
        partialEl.textContent = text;
      } else {
        const partialEl = this.elements.transcriptContainer.querySelector('.transcript-partial');
        if (partialEl) partialEl.remove();
        
        const finalEl = document.createElement('div');
        finalEl.className = 'transcript-final';
        finalEl.innerHTML = `<span class="speaker">You:</span> ${this._escapeHtml(text)}`;
        this.elements.transcriptContainer.appendChild(finalEl);
        
        this.currentTranscript = '';
      }
      
      this._scrollToBottom(this.elements.transcriptContainer);
    } catch (error) {
      console.error('Append transcript error:', error);
    }
  }

  _appendAIResponse(chunk) {
    try {
      if (!this.elements.aiResponseContainer) return;
      
      let responseEl = this.elements.aiResponseContainer.querySelector('.ai-response-current');
      if (!responseEl) {
        responseEl = document.createElement('div');
        responseEl.className = 'ai-response-current';
        responseEl.innerHTML = '<span class="speaker">AI:</span> <span class="content"></span>';
        this.elements.aiResponseContainer.appendChild(responseEl);
      }
      
      const contentEl = responseEl.querySelector('.content');
      this.currentAIResponse += chunk;
      contentEl.innerHTML = this._formatResponse(this.currentAIResponse);
      
      this._scrollToBottom(this.elements.aiResponseContainer);
    } catch (error) {
      console.error('Append AI response error:', error);
    }
  }

  _finalizeAIResponse() {
    try {
      const responseEl = this.elements.aiResponseContainer?.querySelector('.ai-response-current');
      if (responseEl) {
        responseEl.classList.remove('ai-response-current');
        responseEl.classList.add('ai-response-complete');
      }
      this.currentAIResponse = '';
    } catch (error) {
      console.error('Finalize AI response error:', error);
    }
  }

  _updateUI(state) {
    try {
      const { startBtn, stopBtn, statusIndicator } = this.elements;
      
      switch (state) {
        case 'idle':
          if (startBtn) startBtn.disabled = false;
          if (stopBtn) stopBtn.disabled = true;
          if (statusIndicator) {
            statusIndicator.textContent = '⚪ Ready';
            statusIndicator.className = 'status-idle';
          }
          break;
          
        case 'requesting':
          if (startBtn) startBtn.disabled = false;
          if (stopBtn) stopBtn.disabled = false;
          if (statusIndicator) {
            statusIndicator.textContent = '🟡 Requesting...';
            statusIndicator.className = 'status-requesting';
          }
          break;
          
        case 'recording':
        case 'active':
          if (startBtn) startBtn.disabled = true;
          if (stopBtn) stopBtn.disabled = false;
          if (statusIndicator) {
            statusIndicator.textContent = '🔴 Recording';
            statusIndicator.className = 'status-recording';
          }
          break;
          
        case 'error':
          if (startBtn) startBtn.disabled = false;
          if (stopBtn) stopBtn.disabled = true;
          if (statusIndicator) {
            statusIndicator.textContent = '⚠️ Error';
            statusIndicator.className = 'status-error';
          }
          break;
      }
    } catch (error) {
      console.error('Update UI error:', error);
    }
  }

  _showError(error) {
    try {
      const toast = document.createElement('div');
      toast.className = 'error-toast';
      toast.textContent = `${error.type || 'Error'}: ${error.message || 'Unknown error'}`;
      document.body.appendChild(toast);
      
      setTimeout(() => {
        try { toast.remove(); } catch (e) {}
      }, 5000);
    } catch (e) {
      console.error('Show error failed:', e);
    }
  }

  _formatResponse(text) {
    try {
      text = text.replace(/```(\w+)?\n?([\s\S]*?)```/g, (_, lang, code) => {
        return `<pre><code class="language-${lang || 'text'}">${this._escapeHtml(code.trim())}</code></pre>`;
      });
      text = text.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
      text = text.replace(/\n/g, '<br>');
      return text;
    } catch (error) {
      return text || '';
    }
  }

  _escapeHtml(text) {
    try {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    } catch (error) {
      return text || '';
    }
  }

  _scrollToBottom(element) {
    try {
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    } catch (e) {}
  }

  destroy() {
    try {
      this.stopCapture();
      if (window.audioAPI) {
        try {
          window.audioAPI.removeAllListeners();
        } catch (e) {}
      }
    } catch (error) {
      console.error('Destroy error:', error);
    }
  }
}

window.AudioPipelineUI = AudioPipelineUI;
