const elements = {
    userInput: document.getElementById('userInput'),
    sendBtn: document.getElementById('sendBtn'),
    stopBtn: document.getElementById('stopGenerationBtn'),
    chatBox: document.getElementById('chatBox'),
    welcomeScreen: document.getElementById('welcomeScreen'),
    moduleView: document.getElementById('moduleView'),
    inputContainer: document.getElementById('inputContainer'),
    newChatBtn: document.getElementById('newChatBtn'),
    historyList: document.getElementById('historyList'),
    emptyHistory: document.getElementById('emptyHistory'),
    clearAllBtn: document.getElementById('clearAllBtn'),
    downloadChatBtn: document.getElementById('downloadChatBtn'),
    fileInput: document.getElementById('fileInput'),
    uploadBtn: document.getElementById('uploadBtn'),
    imagePreviewContainer: document.getElementById('imagePreviewContainer'),
    imagePreview: document.getElementById('imagePreview'),
    removeImageBtn: document.getElementById('removeImageBtn'),
    voiceBtn: document.getElementById('voiceBtn'),
    currentSessionTitle: document.getElementById('currentSessionTitle'),
    toggleSidebarBtn: document.getElementById('toggleSidebarBtn'),
    sidebar: document.getElementById('sidebar'),
    sidebarOverlay: document.getElementById('sidebarOverlay'),
    welcomeModal: document.getElementById('welcomeModal'),
    settingsModal: document.getElementById('settingsModal'),
    toast: document.getElementById('toast'),
    promptList: document.getElementById('promptList'),
    moduleIcon: document.getElementById('moduleIcon'),
    moduleEyebrow: document.getElementById('moduleEyebrow'),
    moduleTitle: document.getElementById('moduleTitle'),
    moduleDescription: document.getElementById('moduleDescription')
};

const STORAGE_KEY = 'biplora-sessions';
const LEGACY_STORAGE_KEY = 'algopro-sessions';
const IMAGE_LIMIT = 3 * 1024 * 1024;
const modules = {
    scripting: {
        title: 'Scripting',
        eyebrow: 'MODULE 01 / SECURE DEVELOPMENT',
        icon: 'fa-terminal',
        description: 'Explore Python and Bash, understand Linux commands, debug scripts, and apply secure coding practices.',
        prompts: [
            'Explain how to safely parse and validate command-line arguments in Python.',
            'Review this script for reliability and secure coding improvements.',
            'Explain what this Linux command does and describe its potential risks.'
        ]
    },
    osint: {
        title: 'OSINT assistance',
        eyebrow: 'MODULE 02 / RESPONSIBLE RESEARCH',
        icon: 'fa-magnifying-glass-chart',
        description: 'Learn ethical, public-source research methods, DNS and WHOIS concepts, metadata awareness, and clear reporting.',
        prompts: [
            'Create a checklist for a lawful public-source research project.',
            'Explain DNS and WHOIS records and what they can and cannot tell an investigator.',
            'Help me structure a privacy-conscious OSINT report using only public information.'
        ]
    },
    labs: {
        title: 'Authorized labs',
        eyebrow: 'MODULE 03 / CONTROLLED PRACTICE',
        icon: 'fa-shield-halved',
        description: 'Learn vulnerability concepts and defensive validation in intentionally vulnerable labs you own or are authorized to use.',
        prompts: [
            'Explain how to set up a safe, isolated practice environment for a beginner security lab.',
            'Describe a vulnerability conceptually and focus on detection and remediation.',
            'Help me understand a TryHackMe, Hack The Box, DVWA, or Metasploitable learning exercise.'
        ]
    },
    help: {
        title: 'Help & support',
        eyebrow: 'GENERAL HELP / PLATFORM GUIDANCE',
        icon: 'fa-circle-question',
        description: 'Get guidance on using BIPLORA, fixing common issues, and understanding responsible-use boundaries.',
        prompts: [
            'How do I start a new session and keep separate conversation histories?',
            'What should I do if the AI service is unavailable?',
            'What kinds of security questions can BIPLORA help with responsibly?'
        ]
    }
};

let sessions = loadSessions();
let currentSessionId = null;
let session = null;
let currentImage = null;
let activeModule = null;
let showDashboard = false;
let requestController = null;
let toastTimer = null;

function loadSessions() {
    try {
        const currentData = localStorage.getItem(STORAGE_KEY);
        const legacyData = currentData === null ? localStorage.getItem(LEGACY_STORAGE_KEY) : null;
        const saved = JSON.parse(currentData || legacyData || '[]');
        if (!Array.isArray(saved)) throw new Error('Saved session data is not a list.');
        const validSessions = saved
            .filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages))
            .map(item => ({
                id: item.id,
                title: typeof item.title === 'string' ? item.title : 'New Session',
                module: modules[item.module] ? item.module : null,
                messages: item.messages.filter(message =>
                    message &&
                    ['user', 'assistant'].includes(message.role) &&
                    typeof message.content === 'string'
                ).map(message => ({
                    role: message.role,
                    content: message.content,
                    ...(typeof message.image === 'string' ? { image: message.image } : {})
                }))
            }));
        if (legacyData !== null) {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(validSessions));
            } catch (error) {
                console.error('[BIPLORA] Could not migrate legacy sessions:', error);
                window.setTimeout(() => showToast('Previous sessions are available, but migration to the new format failed.'), 0);
            }
        }
        return validSessions;
    } catch (error) {
        console.error('[BIPLORA] Could not load saved sessions:', error);
        window.setTimeout(() => showToast('Saved sessions could not be read. A fresh history is ready.'), 0);
        return [];
    }
}

function saveSessions() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    } catch (error) {
        console.error('[BIPLORA] Could not save sessions:', error);
        showToast('Could not save this session. Check browser storage availability.');
    }
}

function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => elements.toast.classList.remove('visible'), 3200);
}

function init() {
    renderHistory();
    if (sessions.length) {
        loadSession(sessions[sessions.length - 1].id);
    } else {
        newSession(false);
    }
    if (!sessionStorage.getItem('biplora-welcomed')) {
        elements.welcomeModal.classList.remove('hidden');
    }
}

function newSession(save = true) {
    const id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    session = { id, title: 'New Session', module: null, messages: [] };
    sessions.push(session);
    currentSessionId = id;
    activeModule = null;
    showDashboard = true;
    currentImage = null;
    renderCurrentView();
    updateTitle();
    if (save) saveSessions();
    renderHistory();
    closeSidebar();
}

function loadSession(id) {
    const selected = sessions.find(item => item.id === id);
    if (!selected) {
        showToast('That session is no longer available.');
        return;
    }
    session = selected;
    currentSessionId = id;
    activeModule = modules[session.module] ? session.module : null;
    showDashboard = false;
    currentImage = null;
    renderCurrentView();
    session.messages.forEach(message => appendMessageUI(message.role, message.content, message.image || null));
    updateTitle();
    renderHistory();
    closeSidebar();
}

function updateTitle() {
    elements.currentSessionTitle.textContent = session ? session.title : 'BIPLORA Dashboard';
}

function renderCurrentView() {
    elements.chatBox.replaceChildren();
    const hasMessages = Boolean(session && session.messages.length);
    const showConversation = hasMessages && !showDashboard;
    elements.welcomeScreen.classList.toggle('hidden', Boolean(activeModule) && !showDashboard || showConversation);
    elements.moduleView.classList.toggle('hidden', !activeModule || showDashboard || showConversation);
    elements.chatBox.classList.toggle('hidden', !showConversation);
    elements.inputContainer.classList.toggle('hidden', !activeModule);
    if (activeModule && !showDashboard && !showConversation) renderModule(activeModule);
    resetImage();
}

function renderModule(moduleKey) {
    const module = modules[moduleKey];
    if (!module) return;
    elements.moduleIcon.innerHTML = `<i class="fa-solid ${module.icon}"></i>`;
    elements.moduleEyebrow.textContent = module.eyebrow;
    elements.moduleTitle.textContent = module.title;
    elements.moduleDescription.textContent = module.description;
    elements.promptList.replaceChildren();
    module.prompts.forEach(prompt => {
        const button = document.createElement('button');
        button.className = 'prompt-btn';
        button.type = 'button';
        const label = document.createElement('span');
        label.textContent = prompt;
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-arrow-right';
        button.append(label, icon);
        button.addEventListener('click', () => {
            elements.userInput.value = prompt;
            elements.userInput.focus();
            resizeInput();
        });
        elements.promptList.appendChild(button);
    });
}

function selectModule(moduleKey) {
    if (!modules[moduleKey]) return;
    activeModule = moduleKey;
    showDashboard = false;
    if (session) {
        session.module = moduleKey;
        saveSessions();
    }
    renderCurrentView();
    updateTitle();
    closeSidebar();
    elements.userInput.focus();
}

function renderHistory() {
    elements.historyList.replaceChildren();
    const reversed = [...sessions].reverse();
    elements.emptyHistory.classList.toggle('hidden', reversed.length > 0);
    reversed.forEach(item => {
        const li = document.createElement('li');
        li.className = `history-item${item.id === currentSessionId ? ' active' : ''}`;
        li.setAttribute('role', 'button');
        li.tabIndex = 0;
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-terminal';
        const info = document.createElement('span');
        info.className = 'terminal-info';
        const name = document.createElement('span');
        name.className = 'terminal-name';
        name.textContent = item.title || 'New Session';
        const preview = document.createElement('span');
        preview.className = 'terminal-preview';
        const lastMessage = item.messages[item.messages.length - 1];
        preview.textContent = lastMessage ? lastMessage.content.slice(0, 45) : 'No messages yet';
        info.append(name, preview);
        const rename = document.createElement('button');
        rename.className = 'rename-session-btn';
        rename.type = 'button';
        rename.setAttribute('aria-label', `Rename ${item.title || 'session'}`);
        rename.title = 'Rename session';
        rename.innerHTML = '<i class="fa-solid fa-pen"></i>';
        rename.addEventListener('click', event => {
            event.stopPropagation();
            renameSession(item.id);
        });
        const remove = document.createElement('button');
        remove.className = 'delete-session-btn';
        remove.type = 'button';
        remove.setAttribute('aria-label', `Delete ${item.title || 'session'}`);
        remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        remove.addEventListener('click', event => {
            event.stopPropagation();
            deleteSession(item.id);
        });
        li.append(icon, info, rename, remove);
        li.addEventListener('click', () => loadSession(item.id));
        li.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                loadSession(item.id);
            }
        });
        elements.historyList.appendChild(li);
    });
}

function renameSession(id) {
    const target = sessions.find(item => item.id === id);
    if (!target) {
        showToast('That session is no longer available.');
        return;
    }
    const enteredTitle = window.prompt('Enter a name for this session:', target.title || 'New Session');
    if (enteredTitle === null) return;
    const title = enteredTitle.trim().slice(0, 60);
    if (!title) {
        showToast('Session names cannot be empty.');
        return;
    }
    target.title = title;
    if (currentSessionId === id) updateTitle();
    saveSessions();
    renderHistory();
}

function deleteSession(id) {
    const target = sessions.find(item => item.id === id);
    if (!target || !window.confirm(`Delete "${target.title || 'this session'}"? This cannot be undone.`)) return;
    sessions = sessions.filter(item => item.id !== id);
    if (currentSessionId === id) {
        if (sessions.length) loadSession(sessions[sessions.length - 1].id);
        else newSession(false);
    }
    saveSessions();
    renderHistory();
}

function appendMessageUI(role, content, image = null, options = {}) {
    const message = document.createElement('article');
    message.className = `message ${role}${options.error ? ' error-message' : ''}`;
    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = role === 'user' ? 'YOU' : 'BIPLORA';
    const wrapper = document.createElement('div');
    wrapper.className = 'message-content-wrapper';
    if (image && role === 'user') {
        const img = document.createElement('img');
        img.src = image;
        img.alt = 'User attached image';
        img.className = 'chat-img';
        wrapper.appendChild(img);
    }
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    if (role === 'assistant' && window.marked && window.DOMPurify) {
        bubble.innerHTML = DOMPurify.sanitize(marked.parse(content || ''), { USE_PROFILES: { html: true } });
        bubble.querySelectorAll('pre code').forEach(block => {
            if (window.hljs) hljs.highlightElement(block);
        });
        bubble.querySelectorAll('pre').forEach(pre => {
            const copyCode = document.createElement('button');
            copyCode.className = 'code-copy-btn';
            copyCode.type = 'button';
            copyCode.textContent = 'Copy';
            copyCode.addEventListener('click', () => copyText(pre.querySelector('code')?.textContent || '', copyCode));
            pre.appendChild(copyCode);
        });
    } else {
        bubble.textContent = content || '';
    }
    wrapper.appendChild(bubble);
    if (role === 'assistant' && !options.error) {
        const tools = document.createElement('div');
        tools.className = 'message-tools';
        const copy = document.createElement('button');
        copy.className = 'copy-btn';
        copy.type = 'button';
        copy.title = 'Copy response';
        copy.setAttribute('aria-label', 'Copy response');
        copy.innerHTML = '<i class="fa-regular fa-copy"></i>';
        copy.addEventListener('click', () => copyText(content, copy));
        tools.appendChild(copy);
        wrapper.appendChild(tools);
    }
    if (options.retry) {
        const retry = document.createElement('button');
        retry.className = 'retry-btn';
        retry.type = 'button';
        retry.title = 'Retry response';
        retry.setAttribute('aria-label', 'Retry response');
        retry.innerHTML = '<i class="fa-solid fa-rotate-right"></i>';
        retry.addEventListener('click', retryLastMessage);
        wrapper.appendChild(retry);
    }
    message.append(label, wrapper);
    elements.chatBox.appendChild(message);
    elements.chatBox.scrollTop = elements.chatBox.scrollHeight;
    return message;
}

async function copyText(text, button) {
    const originalContent = button.innerHTML;
    try {
        await navigator.clipboard.writeText(text);
        button.innerHTML = '<i class="fa-solid fa-check"></i>';
        showToast('Copied to clipboard.');
        window.setTimeout(() => { button.innerHTML = originalContent; }, 1600);
    } catch (error) {
        console.error('[BIPLORA] Clipboard access failed:', error);
        showToast('Clipboard access is unavailable in this browser.');
    }
}

function createTypingIndicator() {
    const message = document.createElement('article');
    message.className = 'message assistant';
    message.setAttribute('aria-label', 'BIPLORA is responding');
    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = 'BIPLORA';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.innerHTML = '<div class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></div>';
    message.append(label, bubble);
    elements.chatBox.appendChild(message);
    elements.chatBox.scrollTop = elements.chatBox.scrollHeight;
    return message;
}

function resetImage() {
    currentImage = null;
    elements.imagePreview.src = '';
    elements.imagePreviewContainer.classList.add('hidden');
    elements.fileInput.value = '';
}

function resizeInput() {
    elements.userInput.style.height = 'auto';
    elements.userInput.style.height = `${Math.min(elements.userInput.scrollHeight, 140)}px`;
}

function updateChatVisibility() {
    showDashboard = false;
    elements.welcomeScreen.classList.add('hidden');
    elements.moduleView.classList.add('hidden');
    elements.chatBox.classList.remove('hidden');
    elements.inputContainer.classList.remove('hidden');
}

function createStreamingMessage() {
    const message = document.createElement('article');
    message.className = 'message assistant';
    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = 'BIPLORA';
    const wrapper = document.createElement('div');
    wrapper.className = 'message-content-wrapper';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    wrapper.appendChild(bubble);
    message.append(label, wrapper);
    elements.chatBox.appendChild(message);
    elements.chatBox.scrollTop = elements.chatBox.scrollHeight;
    return { message, bubble };
}

async function readAIStream(response, onDelta) {
    if (!response.body) throw new Error('The AI service did not return a readable stream.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let completed = false;

    const consumeFrame = frame => {
        let eventType = 'message';
        const data = frame.split(/\r?\n/).reduce((lines, line) => {
            if (line.startsWith('event:')) eventType = line.slice(6).trim();
            if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
            return lines;
        }, []).join('\n').trim();
        if (!data) return;
        if (eventType === 'error') {
            let errorMessage = 'The AI response stream failed.';
            try {
                errorMessage = JSON.parse(data).error || errorMessage;
            } catch (error) {
                // Keep the generic message for malformed error events.
            }
            throw new Error(errorMessage);
        }
        if (data === '[DONE]') {
            completed = true;
            return;
        }

        let payload;
        try {
            payload = JSON.parse(data);
        } catch (error) {
            throw new Error('The AI service returned an invalid stream event.');
        }
        if (typeof payload.delta === 'string') onDelta(payload.delta);
        if (payload.error) throw new Error(payload.error);
    };

    try {
        while (!completed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split(/\r?\n\r?\n/);
            buffer = frames.pop() || '';
            for (const frame of frames) {
                consumeFrame(frame);
                if (completed) break;
            }
        }
        buffer += decoder.decode();
        if (!completed && buffer.trim()) consumeFrame(buffer);
        if (!completed) throw new Error('The AI response stream ended unexpectedly.');
    } finally {
        reader.releaseLock();
    }
}

async function sendMessage(retry = false) {
    if (!session || requestController) return;
    const targetSession = session;
    const targetSessionId = currentSessionId;
    const text = retry ? '' : elements.userInput.value.trim();
    const lastUserMessage = retry ? [...session.messages].reverse().find(item => item.role === 'user') : null;
    const content = retry ? lastUserMessage && lastUserMessage.content : text;
    const image = retry ? lastUserMessage && lastUserMessage.image : currentImage;
    if (!content) return;

    if (!retry) {
        const userMessage = { role: 'user', content, image: image || null };
        session.messages.push(userMessage);
        if (session.messages.filter(item => item.role === 'user').length === 1) {
            session.title = content.replace(/\s+/g, ' ').slice(0, 38) || 'New Session';
            updateTitle();
        }
        elements.userInput.value = '';
        resizeInput();
        resetImage();
        saveSessions();
        renderHistory();
        appendMessageUI('user', content, image);
    } else {
        const lastAssistant = session.messages[session.messages.length - 1];
        elements.chatBox.querySelector('.error-message:last-of-type')?.remove();
        if (lastAssistant && lastAssistant.role === 'assistant') {
            session.messages.pop();
            elements.chatBox.querySelector('.message.assistant:last-of-type')?.remove();
        }
    }
    updateChatVisibility();
    const typing = createTypingIndicator();
    requestController = new AbortController();
    elements.sendBtn.classList.add('hidden');
    elements.stopBtn.classList.remove('hidden');
    elements.uploadBtn.disabled = true;
    elements.voiceBtn.disabled = true;
    const contextMessages = targetSession.messages.slice(-80);
    let latestImageMessage = null;
    contextMessages.forEach(item => {
        if (item.role === 'user' && item.image) latestImageMessage = item;
    });
    const apiMessages = contextMessages.map(item => ({
        role: item.role,
        content: item.content,
        image: item === latestImageMessage ? item.image : undefined
    }));

    const controller = new AbortController();
    requestController = controller;
    let streamingMessage = null;
    let reply = '';
    const isCurrentSession = () => currentSessionId === targetSessionId;

    try {
        const response = await fetch('/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: apiMessages, stream: true }),
            signal: controller.signal
        });
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `AI service returned HTTP ${response.status}.`);
        }
        typing.remove();
        if (isCurrentSession()) streamingMessage = createStreamingMessage();
        await readAIStream(response, delta => {
            reply += delta;
            if (streamingMessage) {
                streamingMessage.bubble.textContent = reply;
                elements.chatBox.scrollTop = elements.chatBox.scrollHeight;
            }
        });
        if (!reply.trim()) throw new Error('The AI service returned an empty response.');
        if (streamingMessage) streamingMessage.message.remove();
        targetSession.messages.push({ role: 'assistant', content: reply });
        saveSessions();
        if (isCurrentSession()) appendMessageUI('assistant', reply);
    } catch (error) {
        typing.remove();
        if (streamingMessage) streamingMessage.message.remove();
        if (reply.trim()) {
            targetSession.messages.push({ role: 'assistant', content: reply });
            saveSessions();
            if (isCurrentSession()) appendMessageUI('assistant', reply);
        }
        if (error.name === 'AbortError') {
            if (isCurrentSession()) appendStatus(reply.trim()
                ? 'Response generation stopped. The partial response was saved.'
                : 'Response generation stopped.');
        } else {
            console.error('[BIPLORA] Request failed:', error);
            if (isCurrentSession()) {
                appendMessageUI('assistant', `Unable to get a response: ${error.message}`, null, { error: true, retry: true });
            }
        }
    } finally {
        requestController = null;
        elements.stopBtn.classList.add('hidden');
        elements.sendBtn.classList.remove('hidden');
        elements.uploadBtn.disabled = false;
        elements.voiceBtn.disabled = false;
    }
}

function appendStatus(text) {
    const status = document.createElement('div');
    status.className = 'message status-message';
    status.textContent = text;
    elements.chatBox.appendChild(status);
}

function retryLastMessage() {
    if (!session || requestController) return;
    sendMessage(true);
}

function closeSidebar() {
    elements.sidebar.classList.remove('open');
    elements.sidebarOverlay.classList.remove('visible');
}

function closeWelcome() {
    elements.welcomeModal.classList.add('hidden');
    sessionStorage.setItem('biplora-welcomed', 'true');
}

function closeSettings() {
    elements.settingsModal.classList.add('hidden');
}

elements.sendBtn.addEventListener('click', () => sendMessage());
elements.stopBtn.addEventListener('click', () => requestController?.abort());
elements.userInput.addEventListener('input', resizeInput);
elements.userInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage();
    }
});
elements.newChatBtn.addEventListener('click', () => newSession());
elements.clearAllBtn.addEventListener('click', () => {
    if (!sessions.length || !window.confirm('Clear all saved sessions? This cannot be undone.')) return;
    if (requestController) requestController.abort();
    sessions = [];
    newSession(false);
    saveSessions();
    renderHistory();
});
elements.downloadChatBtn.addEventListener('click', () => {
    if (!session || !session.messages.length) {
        showToast('There are no messages in this session to export.');
        return;
    }
    const transcript = session.messages.map(message => `[${message.role.toUpperCase()}]\n${message.content}`).join('\n\n---\n\n');
    const objectUrl = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${(session.title || 'biplora-session').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').slice(0, 80)}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
});
elements.uploadBtn.addEventListener('click', () => elements.fileInput.click());
elements.fileInput.addEventListener('change', event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        showToast('Choose an image file to attach.');
        elements.fileInput.value = '';
        return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
        showToast('Use a JPEG, PNG, WebP, or GIF image.');
        elements.fileInput.value = '';
        return;
    }
    if (file.size > IMAGE_LIMIT) {
        showToast('Images must be 3 MB or smaller.');
        elements.fileInput.value = '';
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        currentImage = String(reader.result);
        elements.imagePreview.src = currentImage;
        elements.imagePreviewContainer.classList.remove('hidden');
    };
    reader.onerror = () => {
        console.error('[BIPLORA] Image file could not be read.');
        showToast('The selected image could not be read.');
    };
    reader.readAsDataURL(file);
});
elements.removeImageBtn.addEventListener('click', resetImage);
document.querySelectorAll('[data-module]').forEach(button => button.addEventListener('click', () => selectModule(button.dataset.module)));
document.getElementById('helpModuleBtn').addEventListener('click', () => selectModule('help'));
document.getElementById('backToDashboard').addEventListener('click', () => {
    activeModule = null;
    showDashboard = true;
    if (session) session.module = null;
    saveSessions();
    renderCurrentView();
    updateTitle();
});
document.getElementById('homeBrand').addEventListener('click', event => {
    event.preventDefault();
    activeModule = null;
    showDashboard = true;
    if (session) session.module = null;
    renderCurrentView();
    updateTitle();
    closeSidebar();
});
elements.toggleSidebarBtn.addEventListener('click', () => {
    elements.sidebar.classList.toggle('open');
    elements.sidebarOverlay.classList.toggle('visible');
});
elements.sidebarOverlay.addEventListener('click', closeSidebar);
document.getElementById('enterDashboardBtn').addEventListener('click', closeWelcome);
document.getElementById('closeWelcomeBtn').addEventListener('click', closeWelcome);
document.getElementById('settingsBtn').addEventListener('click', () => elements.settingsModal.classList.remove('hidden'));
document.getElementById('closeSettingsBtn').addEventListener('click', closeSettings);
document.getElementById('closeSettingsDoneBtn').addEventListener('click', closeSettings);
elements.welcomeModal.addEventListener('click', event => { if (event.target === elements.welcomeModal) closeWelcome(); });
elements.settingsModal.addEventListener('click', event => { if (event.target === elements.settingsModal) closeSettings(); });
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        closeWelcome();
        closeSettings();
        closeSidebar();
    }
});

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (SpeechRecognition) {
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.onresult = event => {
        elements.userInput.value = `${elements.userInput.value}${elements.userInput.value ? ' ' : ''}${event.results[0][0].transcript}`;
        resizeInput();
        elements.userInput.focus();
    };
    recognition.onerror = event => {
        console.warn('[BIPLORA] Voice input failed:', event.error);
        showToast(`Voice input failed: ${event.error}.`);
    };
    elements.voiceBtn.addEventListener('click', () => {
        try {
            recognition.start();
        } catch (error) {
            console.warn('[BIPLORA] Voice recognition could not start:', error);
            showToast('Voice input is already active or unavailable.');
        }
    });
} else {
    elements.voiceBtn.disabled = true;
    elements.voiceBtn.title = 'Voice input is not supported in this browser';
}

init();
