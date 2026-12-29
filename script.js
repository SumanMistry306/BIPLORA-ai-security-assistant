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
    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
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

const STORAGE_KEY = 'hexer-sessions';
const LEGACY_STORAGE_KEYS = ['biplora-sessions', 'algopro-sessions'];
const ACTIVE_SESSION_KEY = 'hexer-active-session';
const LEGACY_ACTIVE_SESSION_KEY = 'biplora-active-session';
const WELCOMED_KEY = 'hexer-welcomed';
const LEGACY_WELCOMED_KEY = 'biplora-welcomed';
const IMAGE_LIMIT = 3 * 1024 * 1024;
const AUTO_SCROLL_THRESHOLD_PX = 96;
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
        description: 'Get guidance on using HEXER, fixing common issues, and understanding responsible-use boundaries.',
        prompts: [
            'How do I start a new session and keep separate conversation histories?',
            'What should I do if the AI service is unavailable?',
            'What kinds of security questions can HEXER help with responsibly?'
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

function generateId() {
    return (window.crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function saveActiveSessionId(id) {
    try {
        if (id) localStorage.setItem(ACTIVE_SESSION_KEY, id);
        else localStorage.removeItem(ACTIVE_SESSION_KEY);
    } catch (error) {
        console.warn('[HEXER] Could not store active session id:', error);
    }
}

function loadActiveSessionId() {
    try {
        const currentId = localStorage.getItem(ACTIVE_SESSION_KEY);
        if (currentId !== null) return currentId;
        const legacyId = localStorage.getItem(LEGACY_ACTIVE_SESSION_KEY);
        if (legacyId !== null) {
            try {
                localStorage.setItem(ACTIVE_SESSION_KEY, legacyId);
            } catch (error) {
                console.warn('[HEXER] Could not migrate active session id:', error);
            }
        }
        return legacyId;
    } catch (error) {
        console.warn('[HEXER] Could not read active session id:', error);
        return null;
    }
}

function setStatusState(state, text) {
    if (!elements.statusIndicator || !elements.statusText) return;
    elements.statusIndicator.classList.toggle('is-busy', state === 'busy');
    elements.statusIndicator.classList.toggle('is-error', state === 'error');
    elements.statusText.textContent = text;
}

function loadSessions() {
    try {
        const currentData = localStorage.getItem(STORAGE_KEY);
        let legacyData = null;
        if (currentData === null) {
            for (const key of LEGACY_STORAGE_KEYS) {
                const candidate = localStorage.getItem(key);
                if (candidate !== null) {
                    legacyData = candidate;
                    break;
                }
            }
        }
        const saved = JSON.parse(currentData || legacyData || '[]');
        if (!Array.isArray(saved)) throw new Error('Saved session data is not a list.');
        const validSessions = saved
            .filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages))
            .map(item => ({
                id: item.id,
                title: typeof item.title === 'string' ? item.title : 'New Session',
                module: modules[item.module] ? item.module : null,
                updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
                messages: item.messages.filter(message =>
                    message &&
                    ['user', 'assistant'].includes(message.role) &&
                    typeof message.content === 'string'
                ).map(message => ({
                    id: typeof message.id === 'string' && message.id ? message.id : generateId(),
                    role: message.role,
                    content: message.content,
                    ...(typeof message.image === 'string' ? { image: message.image } : {}),
                    ...(message.role === 'assistant' ? { liked: message.liked === true } : {})
                }))
            }));
        if (legacyData !== null) {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(validSessions));
            } catch (error) {
                console.error('[HEXER] Could not migrate legacy sessions:', error);
                window.setTimeout(() => showToast('Previous sessions are available, but migration to the new format failed.'), 0);
            }
        }
        return validSessions;
    } catch (error) {
        console.error('[HEXER] Could not load saved sessions:', error);
        window.setTimeout(() => showToast('Saved sessions could not be read. A fresh history is ready.'), 0);
        return [];
    }
}

function saveSessions() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
        return true;
    } catch (error) {
        console.error('[HEXER] Could not save sessions:', error);
        const isQuota = error && (error.name === 'QuotaExceededError' || error.code === 22);
        showToast(isQuota
            ? 'Browser storage is full. Delete old sessions or images to keep saving history.'
            : 'Could not save this session. Check browser storage availability.');
        return false;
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
        const lastActiveId = loadActiveSessionId();
        const target = sessions.find(item => item.id === lastActiveId) || sessions[sessions.length - 1];
        loadSession(target.id);
    } else {
        newSession(false);
    }
    if (!sessionStorage.getItem(WELCOMED_KEY) && !sessionStorage.getItem(LEGACY_WELCOMED_KEY)) {
        elements.welcomeModal.classList.remove('hidden');
    }
}

function newSession(save = true) {
    if (session && session.messages.length === 0 && !requestController) {
        const moduleChanged = session.module !== null;
        activeModule = null;
        showDashboard = true;
        session.module = null;
        currentImage = null;
        saveActiveSessionId(session.id);
        if (moduleChanged && save) saveSessions();
        renderCurrentView();
        updateTitle();
        renderHistory();
        closeSidebar();
        return;
    }
    const id = generateId();
    session = { id, title: 'New Session', module: null, updatedAt: Date.now(), messages: [] };
    sessions.push(session);
    currentSessionId = id;
    activeModule = null;
    showDashboard = true;
    currentImage = null;
    saveActiveSessionId(id);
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
    saveActiveSessionId(id);
    renderCurrentView();
    session.messages.forEach(message => appendMessageUI(message.role, message.content, message.image || null, {
        messageId: message.id,
        liked: message.liked === true,
        sessionId: session.id
    }));
    updateTitle();
    renderHistory();
    closeSidebar();
}

function updateTitle() {
    elements.currentSessionTitle.textContent = session ? session.title : 'HEXER Dashboard';
}

function renderCurrentView() {
    elements.chatBox.replaceChildren();
    const hasMessages = Boolean(session && session.messages.length);
    const showConversation = hasMessages && !showDashboard;
    elements.welcomeScreen.classList.toggle('hidden', Boolean(activeModule) && !showDashboard || showConversation);
    elements.moduleView.classList.toggle('hidden', !activeModule || showDashboard || showConversation);
    elements.chatBox.classList.toggle('hidden', !showConversation);
    elements.inputContainer.classList.toggle('hidden', !activeModule && !showConversation);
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
        const selectBtn = document.createElement('button');
        selectBtn.className = 'session-select-btn';
        selectBtn.type = 'button';
        if (item.id === currentSessionId) selectBtn.setAttribute('aria-current', 'true');
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-terminal';
        icon.setAttribute('aria-hidden', 'true');
        const info = document.createElement('span');
        info.className = 'terminal-info';
        const name = document.createElement('span');
        name.className = 'terminal-name';
        name.textContent = item.title || 'New Session';
        const preview = document.createElement('span');
        preview.className = 'terminal-preview';
        const lastMessage = item.messages[item.messages.length - 1];
        preview.textContent = lastMessage ? lastMessage.content.replace(/\s+/g, ' ').slice(0, 45) : 'No messages yet';
        info.append(name, preview);
        selectBtn.append(icon, info);
        selectBtn.addEventListener('click', () => loadSession(item.id));
        const rename = document.createElement('button');
        rename.className = 'rename-session-btn';
        rename.type = 'button';
        rename.setAttribute('aria-label', `Rename ${item.title || 'session'}`);
        rename.title = 'Rename session';
        rename.innerHTML = '<i class="fa-solid fa-pen" aria-hidden="true"></i>';
        rename.addEventListener('click', event => {
            event.stopPropagation();
            renameSession(item.id);
        });
        const remove = document.createElement('button');
        remove.className = 'delete-session-btn';
        remove.type = 'button';
        remove.setAttribute('aria-label', `Delete ${item.title || 'session'}`);
        remove.title = 'Delete session';
        remove.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
        remove.addEventListener('click', event => {
            event.stopPropagation();
            deleteSession(item.id);
        });
        li.append(selectBtn, rename, remove);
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
    target.updatedAt = Date.now();
    if (currentSessionId === id) updateTitle();
    saveSessions();
    renderHistory();
}

function deleteSession(id) {
    const target = sessions.find(item => item.id === id);
    if (!target || !window.confirm(`Delete "${target.title || 'this session'}"? This cannot be undone.`)) return;
    sessions = sessions.filter(item => item.id !== id);
    if (currentSessionId === id) {
        if (sessions.length) {
            loadSession(sessions[sessions.length - 1].id);
        } else {
            session = null;
            currentSessionId = null;
            newSession(false);
        }
    }
    saveSessions();
    renderHistory();
}

function isNearBottom(element) {
    return element.scrollHeight - element.scrollTop - element.clientHeight <= AUTO_SCROLL_THRESHOLD_PX;
}

function scrollChatToBottom() {
    elements.chatBox.scrollTop = elements.chatBox.scrollHeight;
}

function toggleMessageLike(sessionId, messageId, button) {
    const targetSession = sessions.find(item => item.id === sessionId);
    const targetMessage = targetSession?.messages.find(item => item.id === messageId && item.role === 'assistant');
    if (!targetMessage) return;
    const nextLiked = !targetMessage.liked;
    targetMessage.liked = nextLiked;
    targetSession.updatedAt = Date.now();
    button.classList.toggle('active', nextLiked);
    button.setAttribute('aria-pressed', String(nextLiked));
    button.setAttribute('aria-label', nextLiked ? 'Unlike response' : 'Like response');
    button.title = nextLiked ? 'Remove like' : 'Like response';
    button.innerHTML = `<i class="${nextLiked ? 'fa-solid' : 'fa-regular'} fa-thumbs-up" aria-hidden="true"></i><span>${nextLiked ? 'Liked' : 'Like'}</span>`;
    saveSessions();
}

function appendMessageUI(role, content, image = null, options = {}) {
    const message = document.createElement('article');
    message.className = `message ${role}${options.error ? ' error-message' : ''}`;
    if (options.messageId) message.dataset.messageId = options.messageId;
    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = role === 'user' ? 'YOU' : 'HEXER';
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
    if (role === 'assistant' && !options.error && window.marked && window.DOMPurify) {
        bubble.innerHTML = DOMPurify.sanitize(marked.parse(content || ''), { USE_PROFILES: { html: true } });
        bubble.querySelectorAll('a[href]').forEach(link => {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
        });
        bubble.querySelectorAll('table').forEach(table => {
            const tableWrap = document.createElement('div');
            tableWrap.className = 'table-scroll';
            table.parentNode.insertBefore(tableWrap, table);
            tableWrap.appendChild(table);
        });
        bubble.querySelectorAll('pre code').forEach(block => {
            if (window.hljs) hljs.highlightElement(block);
        });
        bubble.querySelectorAll('pre').forEach(pre => {
            const copyCode = document.createElement('button');
            copyCode.className = 'code-copy-btn';
            copyCode.type = 'button';
            copyCode.textContent = 'Copy';
            copyCode.setAttribute('aria-label', 'Copy code block');
            copyCode.addEventListener('click', () => copyText(pre.querySelector('code')?.textContent || '', copyCode, 'code'));
            pre.appendChild(copyCode);
        });
    } else {
        bubble.textContent = content || '';
    }
    wrapper.appendChild(bubble);
    if (role === 'assistant' && (!options.error || options.retry)) {
        const tools = document.createElement('div');
        tools.className = 'message-tools';
        if (!options.error) {
            const copy = document.createElement('button');
            copy.className = 'tool-btn copy-btn';
            copy.type = 'button';
            copy.title = 'Copy response';
            copy.setAttribute('aria-label', 'Copy response');
            copy.innerHTML = '<i class="fa-regular fa-copy" aria-hidden="true"></i><span>Copy</span>';
            copy.addEventListener('click', () => copyText(content, copy, 'message'));
            tools.appendChild(copy);

            if (options.messageId && options.sessionId) {
                const isLiked = options.liked === true;
                const like = document.createElement('button');
                like.className = `tool-btn like-btn${isLiked ? ' active' : ''}`;
                like.type = 'button';
                like.title = isLiked ? 'Remove like' : 'Like response';
                like.setAttribute('aria-label', isLiked ? 'Unlike response' : 'Like response');
                like.setAttribute('aria-pressed', String(isLiked));
                like.innerHTML = `<i class="${isLiked ? 'fa-solid' : 'fa-regular'} fa-thumbs-up" aria-hidden="true"></i><span>${isLiked ? 'Liked' : 'Like'}</span>`;
                like.addEventListener('click', () => toggleMessageLike(options.sessionId, options.messageId, like));
                tools.appendChild(like);
            }
        }
        if (options.retry) {
            const retry = document.createElement('button');
            retry.className = 'retry-btn';
            retry.type = 'button';
            retry.title = 'Retry response';
            retry.setAttribute('aria-label', 'Retry response');
            retry.innerHTML = '<i class="fa-solid fa-rotate-right" aria-hidden="true"></i><span>Retry</span>';
            retry.addEventListener('click', retryLastMessage);
            tools.appendChild(retry);
        }
        wrapper.appendChild(tools);
    }
    message.append(label, wrapper);
    elements.chatBox.appendChild(message);
    scrollChatToBottom();
    return message;
}

function fallbackCopyText(text) {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.top = '-9999px';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } catch {
        ok = false;
    } finally {
        helper.remove();
    }
    return ok;
}

async function copyText(text, button, mode = 'message') {
    const originalContent = button.innerHTML;
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        try {
            await navigator.clipboard.writeText(text);
            copied = true;
        } catch (error) {
            console.warn('[HEXER] Clipboard API failed, trying fallback:', error);
            copied = fallbackCopyText(text);
        }
    } else {
        copied = fallbackCopyText(text);
    }
    if (copied) {
        button.classList.add('is-copied');
        button.innerHTML = mode === 'code'
            ? 'Copied!'
            : '<i class="fa-solid fa-check" aria-hidden="true"></i><span>Copied!</span>';
        showToast('Copied to clipboard.');
        window.setTimeout(() => {
            button.classList.remove('is-copied');
            button.innerHTML = originalContent;
        }, 1600);
    } else {
        showToast('Clipboard access is unavailable in this browser.');
    }
}

function createTypingIndicator() {
    const message = document.createElement('article');
    message.className = 'message assistant typing-indicator';
    message.setAttribute('aria-label', 'HEXER is thinking');
    const label = document.createElement('div');
    label.className = 'message-label';
    label.textContent = 'HEXER';
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const row = document.createElement('div');
    row.className = 'typing-row';
    const dots = document.createElement('div');
    dots.className = 'typing-dots';
    dots.setAttribute('aria-hidden', 'true');
    dots.innerHTML = '<span></span><span></span><span></span>';
    const status = document.createElement('span');
    status.className = 'typing-status';
    status.textContent = 'Thinking…';
    row.append(dots, status);
    bubble.appendChild(row);
    message.append(label, bubble);
    elements.chatBox.appendChild(message);
    scrollChatToBottom();

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        if (seconds >= 2) status.textContent = `Thinking… ${seconds}s`;
    }, 1000);

    return {
        remove() {
            window.clearInterval(timer);
            message.remove();
        }
    };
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
    label.textContent = 'HEXER';
    const wrapper = document.createElement('div');
    wrapper.className = 'message-content-wrapper';
    const bubble = document.createElement('div');
    bubble.className = 'bubble streaming-bubble';
    const textNode = document.createTextNode('');
    bubble.appendChild(textNode);
    wrapper.appendChild(bubble);
    message.append(label, wrapper);
    elements.chatBox.appendChild(message);
    scrollChatToBottom();
    return { message, bubble, textNode };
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

function removeTrailingTurnArtifacts() {
    while (elements.chatBox.lastElementChild) {
        const lastEl = elements.chatBox.lastElementChild;
        if (lastEl.classList.contains('error-message') || lastEl.classList.contains('status-message')) {
            lastEl.remove();
            continue;
        }
        break;
    }
}

async function sendMessage(retry = false) {
    if (!session || requestController) return;
    const targetSession = session;
    const targetSessionId = currentSessionId;
    const text = retry ? '' : elements.userInput.value.trim();
    const lastUserMessage = retry ? [...targetSession.messages].reverse().find(item => item.role === 'user') : null;
    const content = retry ? lastUserMessage && lastUserMessage.content : text;
    const image = retry ? lastUserMessage && lastUserMessage.image : currentImage;
    if (!content) return;

    if (!retry) {
        const userMessage = { id: generateId(), role: 'user', content, image: image || null };
        targetSession.messages.push(userMessage);
        targetSession.updatedAt = Date.now();
        if (targetSession.messages.filter(item => item.role === 'user').length === 1) {
            targetSession.title = content.replace(/\s+/g, ' ').slice(0, 38) || 'New Session';
            updateTitle();
        }
        elements.userInput.value = '';
        resizeInput();
        resetImage();
        saveSessions();
        renderHistory();
        appendMessageUI('user', content, image, { messageId: userMessage.id });
    } else {
        removeTrailingTurnArtifacts();
        const lastMessage = targetSession.messages[targetSession.messages.length - 1];
        if (lastMessage && lastMessage.role === 'assistant') {
            targetSession.messages.pop();
            targetSession.updatedAt = Date.now();
            const lastEl = elements.chatBox.lastElementChild;
            if (lastEl && lastEl.classList.contains('assistant')) lastEl.remove();
            saveSessions();
        }
    }
    updateChatVisibility();
    const typing = createTypingIndicator();
    const controller = new AbortController();
    requestController = controller;
    elements.chatBox.setAttribute('aria-busy', 'true');
    elements.chatBox.classList.add('is-streaming');
    elements.sendBtn.classList.add('hidden');
    elements.sendBtn.disabled = true;
    elements.stopBtn.classList.remove('hidden');
    elements.uploadBtn.disabled = true;
    elements.voiceBtn.disabled = true;
    setStatusState('busy', 'SENDING…');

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

    let streamingMessage = null;
    let reply = '';
    let pendingScrollFrame = null;
    const isCurrentSession = () => currentSessionId === targetSessionId;
    const scheduleScroll = () => {
        if (pendingScrollFrame !== null || !isCurrentSession() || !isNearBottom(elements.chatBox)) return;
        pendingScrollFrame = window.requestAnimationFrame(() => {
            pendingScrollFrame = null;
            scrollChatToBottom();
        });
    };
    const saveAssistantReply = textContent => {
        const assistantMessage = { id: generateId(), role: 'assistant', content: textContent, liked: false };
        targetSession.messages.push(assistantMessage);
        targetSession.updatedAt = Date.now();
        if (sessions.includes(targetSession)) {
            saveSessions();
            renderHistory();
        }
        if (isCurrentSession()) {
            appendMessageUI('assistant', textContent, null, {
                messageId: assistantMessage.id,
                liked: false,
                sessionId: targetSessionId
            });
        }
    };

    try {
        const response = await fetch('/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: apiMessages, stream: true }),
            signal: controller.signal
        });
        setStatusState('busy', 'THINKING…');
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `AI service returned HTTP ${response.status}.`);
        }

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
            const data = await response.json().catch(() => null);
            if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
                throw new Error(data?.error || 'The AI service returned an empty response.');
            }
            typing.remove();
            reply = data.reply;
            saveAssistantReply(reply);
            setStatusState('ready', 'READY');
            return;
        }

        await readAIStream(response, delta => {
            if (!delta) return;
            if (!streamingMessage) {
                typing.remove();
                setStatusState('busy', 'STREAMING');
                if (isCurrentSession()) streamingMessage = createStreamingMessage();
            }
            const shouldScroll = isCurrentSession() && isNearBottom(elements.chatBox);
            reply += delta;
            if (streamingMessage) {
                streamingMessage.textNode.appendData(delta);
                if (shouldScroll) scheduleScroll();
            }
        });
        typing.remove();
        if (!reply.trim()) throw new Error('The AI service returned an empty response.');
        if (streamingMessage) streamingMessage.message.remove();
        saveAssistantReply(reply);
        setStatusState('ready', 'READY');
    } catch (error) {
        typing.remove();
        if (streamingMessage) streamingMessage.message.remove();
        if (reply.trim()) {
            saveAssistantReply(reply);
        }
        if (error.name === 'AbortError') {
            setStatusState('error', 'CANCELLED');
            window.setTimeout(() => {
                if (!requestController && elements.statusText.textContent === 'CANCELLED') {
                    setStatusState('ready', 'READY');
                }
            }, 2200);
            if (isCurrentSession()) appendStatus(reply.trim()
                ? 'Response generation stopped. The partial response was saved.'
                : 'Response generation stopped.');
        } else {
            console.error('[HEXER] Request failed:', error);
            setStatusState('error', 'ERROR');
            if (isCurrentSession()) {
                appendMessageUI('assistant', `Unable to get a response: ${error.message}`, null, { error: true, retry: true });
            }
        }
    } finally {
        if (pendingScrollFrame !== null) window.cancelAnimationFrame(pendingScrollFrame);
        requestController = null;
        elements.chatBox.removeAttribute('aria-busy');
        elements.chatBox.classList.remove('is-streaming');
        elements.stopBtn.classList.add('hidden');
        elements.sendBtn.classList.remove('hidden');
        elements.sendBtn.disabled = false;
        elements.uploadBtn.disabled = false;
        elements.voiceBtn.disabled = false;
    }
}

function appendStatus(text) {
    const status = document.createElement('div');
    status.className = 'message status-message';
    status.textContent = text;
    elements.chatBox.appendChild(status);
    scrollChatToBottom();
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
    sessionStorage.setItem(WELCOMED_KEY, 'true');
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
    session = null;
    currentSessionId = null;
    saveActiveSessionId(null);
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
    link.download = `${(session.title || 'hexer-session').replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').slice(0, 80)}.txt`;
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
        console.error('[HEXER] Image file could not be read.');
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
    if (session && session.module !== null) {
        session.module = null;
        saveSessions();
    }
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
        console.warn('[HEXER] Voice input failed:', event.error);
        showToast(`Voice input failed: ${event.error}.`);
    };
    elements.voiceBtn.addEventListener('click', () => {
        try {
            recognition.start();
        } catch (error) {
            console.warn('[HEXER] Voice recognition could not start:', error);
            showToast('Voice input is already active or unavailable.');
        }
    });
} else {
    elements.voiceBtn.disabled = true;
    elements.voiceBtn.title = 'Voice input is not supported in this browser';
}

init();
