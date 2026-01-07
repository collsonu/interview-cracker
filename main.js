const { app, BrowserWindow, ipcMain, desktopCapturer, session } = require('electron')
const path = require('path')
require('dotenv').config()

let mainWindow
let audioPipelineHandler = null

// ============================================
// Register IPC Handlers ONCE at startup
// ============================================
function registerAudioIPCHandlers() {
  // Start audio pipeline
  ipcMain.handle('audio-pipeline-start', async (event, { apiKey, provider }) => {
    try {
      const selectedProvider = provider || process.env.AI_PROVIDER || 'groq'
      const key = apiKey || (selectedProvider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GROQ_API_KEY)
      
      if (!audioPipelineHandler) {
        try {
          initializeAudioPipeline()
        } catch (e) {
          console.error('Pipeline init error:', e)
          return { success: false, error: e.message }
        }
      }
      
      try {
        audioPipelineHandler.initialize(key, selectedProvider)
      } catch (e) {
        console.error('Pipeline initialize error:', e)
        return { success: false, error: e.message }
      }
      
      audioPipelineHandler.isActive = true
      
      try {
        mainWindow.webContents.send('audio-state', 'active')
      } catch (e) {}
      
      return { success: true }
    } catch (error) {
      console.error('Audio pipeline start error:', error)
      return { success: false, error: error.message }
    }
  })

  // Stop audio pipeline
  ipcMain.handle('audio-pipeline-stop', async () => {
    try {
      if (audioPipelineHandler) {
        audioPipelineHandler.isActive = false
        if (audioPipelineHandler.stt) {
          try {
            await audioPipelineHandler.stt.flush()
            audioPipelineHandler.stt.reset()
          } catch (e) {}
        }
        if (audioPipelineHandler.ai) {
          try {
            audioPipelineHandler.ai.abort()
          } catch (e) {}
        }
        try {
          await audioPipelineHandler.flushTranscriptBuffer()
        } catch (e) {}
      }
      try {
        mainWindow.webContents.send('audio-state', 'stopped')
      } catch (e) {}
      return { success: true }
    } catch (error) {
      console.error('Audio pipeline stop error:', error)
      return { success: false, error: error.message }
    }
  })

  // Receive audio chunks from renderer
  ipcMain.on('audio-chunk', (event, arrayBuffer) => {
    try {
      if (!audioPipelineHandler || !audioPipelineHandler.isActive) return
      
      const buffer = Buffer.from(arrayBuffer)
      if (audioPipelineHandler.stt) {
        try {
          audioPipelineHandler.stt.addAudioChunk(buffer)
        } catch (e) {}
      }
    } catch (error) {
      // Silently ignore chunk errors
    }
  })

  // Manual text input to AI
  ipcMain.handle('send-text-to-ai', async (event, text) => {
    try {
      if (!audioPipelineHandler || !audioPipelineHandler.ai) {
        return { success: false, error: 'AI not initialized' }
      }
      
      try {
        mainWindow.webContents.send('transcript-final', text)
      } catch (e) {}
      
      try {
        await audioPipelineHandler.ai.streamResponse(text)
      } catch (e) {
        return { success: false, error: e.message }
      }
      
      return { success: true }
    } catch (error) {
      return { success: false, error: error.message }
    }
  })

  // Clear conversation
  ipcMain.handle('clear-conversation', () => {
    try {
      if (audioPipelineHandler) {
        if (audioPipelineHandler.ai) {
          try {
            audioPipelineHandler.ai.clearHistory()
          } catch (e) {}
        }
        audioPipelineHandler.transcriptBuffer = ''
      }
      return { success: true }
    } catch (error) {
      return { success: true }
    }
  })
}

// ============================================
// Window Creation
// ============================================
const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    transparent: true,
    frame: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
      // Enable media permissions
      experimentalFeatures: true
    }
  })

  mainWindow.setContentProtection(true)
  
  // Handle permission requests for media
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    try {
      const allowedPermissions = ['media', 'mediaKeySystem', 'display-capture', 'audioCapture'];
      callback(allowedPermissions.includes(permission));
    } catch (e) {
      callback(false);
    }
  });
  
  mainWindow.loadFile('renderer/sensitive.html')
  
  // Initialize audio pipeline handler (without registering IPC again)
  initializeAudioPipeline()
}

/**
 * Initialize the audio pipeline handler
 */
function initializeAudioPipeline() {
  try {
    const { AudioPipelineHandler } = require('./src/audio/ipcHandlers')
    
    if (audioPipelineHandler) {
      try {
        audioPipelineHandler.destroy()
      } catch (e) {}
    }
    
    audioPipelineHandler = new AudioPipelineHandler(mainWindow, {
      systemPrompt: 'You are an interview assistant. Answer all questions as if the user is in a job interview. Provide concise, professional, and well-structured answers. Format responses with bullet points or numbered lists when appropriate. Keep answers brief but comprehensive, suitable for verbal delivery in an interview setting.'
    })
  } catch (error) {
    console.error('Initialize audio pipeline error:', error)
  }
}

// Disable hardware acceleration to fix GPU errors
app.disableHardwareAcceleration()

// Handle crashes
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (error) => {
  console.error('Unhandled rejection:', error);
});

app.whenReady().then(() => {
  // Register IPC handlers ONCE before creating window
  registerAudioIPCHandlers()
  createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

// Handle renderer crashes
app.on('render-process-gone', (event, webContents, details) => {
  console.error('Renderer crashed:', details);
});

// ============================================
// Chat API Handler (existing)
// ============================================

let conversationHistory = [];
let messageCount = 0;

ipcMain.handle('chat-with-ai', async (event, message) => {
  try {
    const { OpenAI } = require('openai')
    const provider = process.env.AI_PROVIDER || 'groq'
    
    const client = new OpenAI({
      apiKey: provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GROQ_API_KEY,
      baseURL: provider === 'openai' ? 'https://api.openai.com/v1' : 'https://api.groq.com/openai/v1'
    })

    if (conversationHistory.length === 0) {
      conversationHistory.push({
        role: 'system',
        content: 'You are an interview assistant. Answer all questions as if the user is in a job interview. Provide concise, professional, and well-structured answers. Format responses with bullet points or numbered lists when appropriate. Keep answers brief but comprehensive, suitable for verbal delivery in an interview setting.'
      });
    }

    conversationHistory.push({ role: 'user', content: message });
    messageCount++;
    
    if (messageCount > 20) {
      conversationHistory = [conversationHistory[0]];
      messageCount = 0;
    }

    if (conversationHistory.length > 8) {
      const systemPrompt = conversationHistory[0];
      conversationHistory = [systemPrompt, ...conversationHistory.slice(-7)];
    }

    const completion = await client.chat.completions.create({
      model: provider === 'openai' ? 'gpt-4o-mini' : 'llama-3.1-8b-instant',
      messages: conversationHistory,
      max_tokens: 2000,
      temperature: 0.7
    })

    const response = completion.choices[0].message.content;
    conversationHistory.push({ role: 'assistant', content: response });

    return response;
  } catch (error) {
    console.error('Groq API Error:', error)
    return `Error: ${error.message}`
  }
})

// ============================================
// Navigation Handlers
// ============================================

ipcMain.handle('close-app', () => {
  app.quit()
})

ipcMain.handle('switch-to-notes', () => {
  mainWindow.loadFile('renderer/notes.html')
  setTimeout(() => {
    mainWindow.webContents.executeJavaScript(`
      document.querySelectorAll('input, textarea, button').forEach(el => {
        el.disabled = false;
        el.removeAttribute('disabled');
      });
    `);
  }, 200);
})

ipcMain.handle('switch-to-chat', () => {
  mainWindow.loadFile('renderer/sensitive.html')
  setTimeout(() => {
    mainWindow.webContents.executeJavaScript(`
      document.querySelectorAll('input, textarea, button').forEach(el => {
        el.disabled = false;
        el.removeAttribute('disabled');
      });
    `);
  }, 200);
})

ipcMain.handle('switch-to-audio', () => {
  mainWindow.loadFile('renderer/audio.html')
  setTimeout(() => {
    mainWindow.webContents.executeJavaScript(`
      document.querySelectorAll('input, textarea, button').forEach(el => {
        el.disabled = false;
        el.removeAttribute('disabled');
      });
    `);
  }, 200);
})

// Get desktop sources for audio capture
ipcMain.handle('get-desktop-sources', async () => {
  try {
    const sources = await desktopCapturer.getSources({ 
      types: ['window', 'screen'],
      thumbnailSize: { width: 150, height: 150 }
    });
    return sources.map(source => ({
      id: source.id,
      name: source.name,
      thumbnail: source.thumbnail ? source.thumbnail.toDataURL() : ''
    }));
  } catch (error) {
    console.error('Error getting desktop sources:', error);
    return [];
  }
})
