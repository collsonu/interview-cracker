/**
 * Streaming AI Response Module - Main Process
 * Handles OpenAI/Groq streaming chat completions using OpenAI SDK
 */

const { EventEmitter } = require('events');

class StreamingAI extends EventEmitter {
  constructor(options = {}) {
    super();
    this.apiKey = options.apiKey;
    this.provider = options.provider || 'groq';
    this.model = options.model || 'llama-3.1-8b-instant';
    this.systemPrompt = options.systemPrompt || 'You are a helpful assistant. Provide concise, clear answers.';
    
    // Conversation history
    this.conversationHistory = [];
    this.maxHistoryLength = options.maxHistoryLength || 10;
    
    // OpenAI client
    this.client = null;
    this._initClient();
  }

  _initClient() {
    try {
      const { OpenAI } = require('openai');
      this.client = new OpenAI({
        apiKey: this.apiKey,
        baseURL: this.provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1'
      });
    } catch (error) {
      console.error('Failed to init OpenAI client:', error);
    }
  }

  /**
   * Send message and stream response
   */
  async streamResponse(userMessage) {
    try {
      if (!this.client) {
        this._initClient();
      }

      // Add to history
      this.conversationHistory.push({ role: 'user', content: userMessage });
      this._trimHistory();
      
      // Build messages array
      const messages = [
        { role: 'system', content: this.systemPrompt },
        ...this.conversationHistory
      ];

      let fullResponse = '';

      try {
        const stream = await this.client.chat.completions.create({
          model: this.model,
          messages,
          stream: true,
          max_tokens: 1000,
          temperature: 0.7
        });

        for await (const chunk of stream) {
          try {
            const content = chunk.choices?.[0]?.delta?.content;
            if (content) {
              fullResponse += content;
              this.emit('chunk', content);
            }
          } catch (e) {
            // Ignore chunk errors
          }
        }
      } catch (streamError) {
        console.error('Stream error:', streamError);
        this.emit('error', streamError);
        throw streamError;
      }

      // Add assistant response to history
      if (fullResponse) {
        this.conversationHistory.push({ role: 'assistant', content: fullResponse });
      }
      
      this.emit('complete', fullResponse);
      return fullResponse;
      
    } catch (error) {
      console.error('AI response error:', error);
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Abort current stream (not fully supported with SDK)
   */
  abort() {
    this.emit('aborted');
  }

  /**
   * Clear conversation history
   */
  clearHistory() {
    this.conversationHistory = [];
  }

  /**
   * Trim history to max length
   */
  _trimHistory() {
    if (this.conversationHistory.length > this.maxHistoryLength) {
      this.conversationHistory = this.conversationHistory.slice(-this.maxHistoryLength);
    }
  }
}

module.exports = { StreamingAI };
