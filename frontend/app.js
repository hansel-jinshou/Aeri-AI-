const $ = (selector) => document.querySelector(selector);

const sidebar = $("#sidebar");
const overlay = $("#overlay");
const conversationList = $("#conversationList");
const messagesEl = $("#messages");
const chatScroll = $("#chatScroll");
const welcome = $("#welcome");
const composerForm = $("#composerForm");
const messageInput = $("#messageInput");
const sendButton = $("#sendButton");
const topbarChatTitle = $("#topbarChatTitle");
const loginScreen = $("#loginScreen");

// Keep the chat composer visible when the Android on-screen keyboard opens.
// VirtualKeyboard is used when supported; VisualViewport is the fallback.
const appShell = document.querySelector(".app-shell");

function updateViewportForKeyboard() {
  let availableHeight = window.innerHeight;

  if ("virtualKeyboard" in navigator) {
    const keyboardHeight = navigator.virtualKeyboard.boundingRect.height || 0;
    if (keyboardHeight > 0) availableHeight = window.innerHeight - keyboardHeight;
  } else if (window.visualViewport) {
    availableHeight = window.visualViewport.height;
  }

  if (appShell && availableHeight > 200) {
    appShell.style.height = `${Math.round(availableHeight)}px`;
  }
}

if ("virtualKeyboard" in navigator) {
  navigator.virtualKeyboard.overlaysContent = true;
  navigator.virtualKeyboard.addEventListener("geometrychange", updateViewportForKeyboard);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener("resize", updateViewportForKeyboard);
  window.visualViewport.addEventListener("scroll", updateViewportForKeyboard);
}
window.addEventListener("resize", updateViewportForKeyboard);
updateViewportForKeyboard();

let activeConversationId = null;
let isBusy = false;
let activeController = null;
let conversations = [];
let adultModeEnabled = false;

function scrollToBottom() {
  requestAnimationFrame(() => {
    chatScroll.scrollTop = chatScroll.scrollHeight;
  });
}

function setBusy(value) {
  isBusy = value;
  sendButton.classList.toggle("busy", value);
  sendButton.setAttribute("aria-label", value ? "Stop generating" : "Send message");
}

function closeSidebar() {
  sidebar.classList.remove("open");
  overlay.classList.remove("show");
}

function openSidebar() {
  sidebar.classList.add("open");
  overlay.classList.add("show");
}

$("#openSidebar").addEventListener("click", openSidebar);
$("#closeSidebar").addEventListener("click", closeSidebar);
overlay.addEventListener("click", closeSidebar);

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    loginScreen.classList.remove("hidden");
    throw new Error(data.error || "Please unlock Aeri.");
  }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function renderMarkdown(source) {
  // Escape HTML first; only a small safe Markdown subset is rendered.
  let value = String(source).replace(/[&<>"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
  })[char]);

  const codeBlocks = [];
  value = value.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const index = codeBlocks.length;
    codeBlocks.push({ lang, code });
    return `@@CODEBLOCK${index}@@`;
  });

  value = value
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");

  value = value.replace(/@@CODEBLOCK(\d+)@@/g, (_, index) => {
    const block = codeBlocks[Number(index)];
    return `<pre><code>${block.code}</code></pre>`;
  });

  return value;
}

function addMessage(role, content, { error = false } = {}) {
  const row = document.createElement("article");
  row.className = `message ${role}${error ? " error" : ""}`;

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.innerHTML = renderMarkdown(content);
  row.appendChild(bubble);

  if (role === "assistant" && !error) {
    const tools = document.createElement("div");
    tools.className = "message-tools";
    const copy = document.createElement("button");
    copy.className = "copy-button";
    copy.type = "button";
    copy.textContent = "Copy response";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(content);
        copy.textContent = "Copied!";
        setTimeout(() => copy.textContent = "Copy response", 1200);
      } catch {
        copy.textContent = "Copy unavailable";
      }
    });
    tools.appendChild(copy);
    row.appendChild(tools);
  }

  messagesEl.appendChild(row);
  scrollToBottom();
}

function showWelcome(show) {
  welcome.style.display = show ? "" : "none";
}

async function refreshConversations() {
  const data = await api("/api/conversations");
  conversations = data.conversations || [];
  conversationList.innerHTML = "";

  for (const item of conversations) {
    const row = document.createElement("div");
    row.className = "history-item" + (item.id === activeConversationId ? " active" : "");
    const title = document.createElement("span");
    title.className = "history-title";
    title.textContent = item.title || "New chat";
    title.addEventListener("click", () => openConversation(item.id));
    const menu = document.createElement("button");
    menu.className = "history-menu";
    menu.type = "button";
    menu.textContent = "···";
    menu.title = "Conversation options";
    menu.addEventListener("click", async (event) => {
      event.stopPropagation();
      const choice = prompt("Type a new title, or enter DELETE to delete this chat:", item.title);
      if (choice === null) return;
      if (choice.trim().toUpperCase() === "DELETE") {
        if (!confirm("Delete this conversation permanently?")) return;
        await api(`/api/conversations/${item.id}`, { method: "DELETE" });
        if (activeConversationId === item.id) {
          activeConversationId = null;
          messagesEl.innerHTML = "";
          showWelcome(true);
          topbarChatTitle.textContent = "New conversation";
        }
      } else if (choice.trim()) {
        await api(`/api/conversations/${item.id}`, {
          method: "PATCH",
          body: JSON.stringify({ title: choice.trim() }),
        });
      }
      await refreshConversations();
    });
    row.append(title, menu);
    conversationList.appendChild(row);
  }
}

async function createConversation() {
  const data = await api("/api/conversations", {
    method: "POST",
    body: JSON.stringify({ title: "New chat" }),
  });
  activeConversationId = data.id;
  messagesEl.innerHTML = "";
  showWelcome(true);
  topbarChatTitle.textContent = "New conversation";
  await refreshConversations();
  closeSidebar();
}

async function openConversation(id) {
  if (isBusy) stopGeneration();
  const data = await api(`/api/conversations/${id}/messages`);
  activeConversationId = id;
  messagesEl.innerHTML = "";
  showWelcome(data.messages.length === 0);
  for (const message of data.messages) addMessage(message.role, message.content);
  const selected = conversations.find((item) => item.id === id);
  topbarChatTitle.textContent = selected?.title || "Conversation";
  await refreshConversations();
  closeSidebar();
}

async function sendMessage(text) {
  if (isBusy || !text.trim()) return;
  if (!activeConversationId) await createConversation();

  showWelcome(false);
  addMessage("user", text);
  messageInput.value = "";
  resizeInput();
  setBusy(true);

  const controller = new AbortController();
  activeController = controller;

  try {
    const data = await api("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        conversation_id: activeConversationId,
        message: text,
      }),
      signal: controller.signal,
    });
    if (!controller.signal.aborted) {
      addMessage("assistant", data.response);
      await refreshConversations();
      const selected = conversations.find((item) => item.id === activeConversationId);
      topbarChatTitle.textContent = selected?.title || "Conversation";
    }
  } catch (error) {
    if (error.name !== "AbortError") addMessage("assistant", error.message, { error: true });
  } finally {
    if (activeController === controller) {
      activeController = null;
      setBusy(false);
    }
  }
}

function stopGeneration() {
  if (activeController) activeController.abort();
  activeController = null;
  setBusy(false);
}

composerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isBusy) {
    stopGeneration();
    return;
  }
  const text = messageInput.value.trim();
  if (text) sendMessage(text);
});

messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composerForm.requestSubmit();
  }
});

function resizeInput() {
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 180) + "px";
}
messageInput.addEventListener("input", resizeInput);

document.querySelectorAll(".prompt-card").forEach((button) => {
  button.addEventListener("click", () => {
    messageInput.value = button.dataset.prompt || "";
    messageInput.focus();
    resizeInput();
  });
});

$("#newChatButton").addEventListener("click", createConversation);
$("#newChatTop").addEventListener("click", createConversation);

$("#logoutButton").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST" }).catch(() => {});
  loginScreen.classList.remove("hidden");
});

$("#loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#loginError").textContent = "";
  try {
    await api("/api/login", {
      method: "POST",
      body: JSON.stringify({ password: $("#passwordInput").value }),
    });
    loginScreen.classList.add("hidden");
    $("#passwordInput").value = "";
    await initialize();
  } catch (error) {
    $("#loginError").textContent = error.message;
  }
});


const adultModeButton = $("#adultModeButton");
const adultGate = $("#adultGate");
const adultConfirm = $("#adultConfirm");
const adultEnable = $("#adultEnable");

function renderAdultMode() {
  adultModeButton.textContent = adultModeEnabled ? "18+ ON" : "18+ OFF";
  adultModeButton.classList.toggle("active", adultModeEnabled);
  adultModeButton.setAttribute("aria-pressed", String(adultModeEnabled));
}

adultModeButton.addEventListener("click", async () => {
  if (adultModeEnabled) {
    try {
      const data = await api("/api/adult-mode", {
        method: "POST", body: JSON.stringify({ enabled: false })
      });
      adultModeEnabled = data.enabled;
      renderAdultMode();
    } catch (error) { addMessage("assistant", error.message, { error: true }); }
    return;
  }
  adultConfirm.checked = false;
  adultEnable.disabled = true;
  adultGate.classList.remove("hidden");
});

adultConfirm.addEventListener("change", () => {
  adultEnable.disabled = !adultConfirm.checked;
});
$("#adultCancel").addEventListener("click", () => adultGate.classList.add("hidden"));
adultGate.addEventListener("click", (event) => {
  if (event.target === adultGate) adultGate.classList.add("hidden");
});
adultEnable.addEventListener("click", async () => {
  if (!adultConfirm.checked) return;
  adultEnable.disabled = true;
  try {
    const data = await api("/api/adult-mode", {
      method: "POST",
      body: JSON.stringify({ enabled: true, confirmed: true })
    });
    adultModeEnabled = data.enabled;
    renderAdultMode();
    adultGate.classList.add("hidden");
  } catch (error) {
    addMessage("assistant", error.message, { error: true });
  } finally {
    adultEnable.disabled = !adultConfirm.checked;
  }
});

async function loadAdultMode() {
  const data = await api("/api/adult-mode");
  adultModeEnabled = data.enabled === true;
  renderAdultMode();
}

async function initialize() {
  try {
    await loadAdultMode();
    await refreshConversations();
    if (conversations.length) {
      await openConversation(conversations[0].id);
    } else {
      await createConversation();
    }
  } catch (error) {
    console.error(error);
  }
}

initialize();
