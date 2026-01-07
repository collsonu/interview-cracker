document.addEventListener('DOMContentLoaded', () => {
    const sensitiveBtn = document.getElementById('sensitive-btn');
    const sendBtn = document.getElementById('send-btn');
    const messageInput = document.getElementById('message-input');
    const chatMessages = document.getElementById('chat-messages');
    const closeBtn = document.getElementById('close-btn');
    const closeSensitiveBtn = document.getElementById('close-sensitive-btn');

    // Open sensitive panel
    sensitiveBtn?.addEventListener('click', async () => {
        await window.electronAPI.openSensitivePanel();
    });

    // Send AI message
    const sendMessage = async () => {
        const message = messageInput.value.trim();
        if (!message) return;

        // Add user message
        addMessage(message, 'user');
        messageInput.value = '';

        // Add loading indicator
        const loadingDiv = addMessage('Thinking...', 'ai');
        
        try {
            const response = await window.electronAPI.chatWithAI(message);
            loadingDiv.textContent = response;
        } catch (error) {
            loadingDiv.textContent = `Error: ${error.message}`;
        }
    };

    sendBtn?.addEventListener('click', sendMessage);
    messageInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            sendMessage();
        }
    });

    function addMessage(text, sender) {
        const messageDiv = document.createElement('div');
        messageDiv.className = `message ${sender}`;
        messageDiv.textContent = text;
        chatMessages.appendChild(messageDiv);
        chatMessages.scrollTop = chatMessages.scrollHeight;
        return messageDiv;
    }

    // Close button handlers
    closeBtn?.addEventListener('click', () => {
        window.electronAPI.closeApp();
    });

    closeSensitiveBtn?.addEventListener('click', () => {
        window.close();
    });
});