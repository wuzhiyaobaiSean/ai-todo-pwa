// ================== Firebase 初始化 ==================
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { getAuth, signInAnonymously, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import { getFirestore, collection, doc, setDoc, getDocs, query, where, deleteDoc, updateDoc } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js';

// 替换为你的 Firebase 配置
const firebaseConfig = {
    apiKey: "AIzaSyC-bEJ04F7HeuxC-0hm3-ZrxOmzz5RtfWE",
    authDomain: "ai-todo-pwa-b8488.firebaseapp.com",
    projectId: "ai-todo-pwa-b8488",
    storageBucket: "ai-todo-pwa-b8488.firebasestorage.app",
    messagingSenderId: "331715849798",
    appId: "1:331715849798:web:77d42fc30223eb3e39e447"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// ================== DeepSeek API 配置 ==================
const DEEPSEEK_API_KEY = 'sk-0fcdff3a6afc4162ba4f874ef7bc09d5'; // 替换

// ================== 全局变量 ==================
let tasks = [];
let currentUser = null;
let currentFilter = 'all';
let ganttChart = null;

// DOM 元素
const taskInput = document.getElementById('taskInput');
const addBtn = document.getElementById('addBtn');
const micBtn = document.getElementById('micBtn');
const todoList = document.getElementById('todoList');
const themeToggle = document.getElementById('themeToggle');
const filters = document.querySelectorAll('.filter');
const aiSortBtn = document.getElementById('aiSortBtn');
const aiSuggestBtn = document.getElementById('aiSuggestBtn');
const aiOptimizeBtn = document.getElementById('aiOptimizeBtn');
const loginBtn = document.getElementById('loginBtn');
const userEmailSpan = document.getElementById('userEmail');
const toggleGanttBtn = document.getElementById('toggleGanttBtn');
const ganttContainer = document.getElementById('ganttContainer');

// ================== 辅助函数 ==================
function formatDate(date) {
    return date.toISOString().split('T')[0];
}

// ================== 登录状态监听 ==================
onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUser = user;
        userEmailSpan.textContent = `匿名用户 (${user.uid.slice(0,6)})`;
        loginBtn.textContent = '退出';
        loadTasksFromFirestore();
    } else {
        currentUser = null;
        userEmailSpan.textContent = '未登录';
        loginBtn.textContent = '登录/注册';
        tasks = [];
        renderTasks();
        if (ganttChart) {
            ganttContainer.style.display = 'none';
            toggleGanttBtn.textContent = '📊 显示甘特图';
        }
    }
});

loginBtn.addEventListener('click', () => {
    if (currentUser) {
        signOut(auth);
    } else {
        signInAnonymously(auth).catch(err => alert('登录失败：' + err.message));
    }
});

// ================== Firestore 操作 ==================
async function loadTasksFromFirestore() {
    if (!currentUser) return;
    const q = query(collection(db, 'tasks'), where('userId', '==', currentUser.uid));
    const querySnapshot = await getDocs(q);
    tasks = querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
    }));
    renderTasks();
    if (ganttContainer.style.display !== 'none') renderGantt();
}

async function saveTaskToFirestore(task) {
    if (!currentUser) return;
    if (task.id) {
        await setDoc(doc(db, 'tasks', task.id), { ...task, userId: currentUser.uid });
    } else {
        const docRef = doc(collection(db, 'tasks'));
        task.id = docRef.id;
        await setDoc(docRef, { ...task, userId: currentUser.uid });
    }
}

async function deleteTaskFromFirestore(taskId) {
    if (!currentUser) return;
    await deleteDoc(doc(db, 'tasks', taskId));
}

async function updateTaskInFirestore(taskId, updates) {
    if (!currentUser) return;
    await updateDoc(doc(db, 'tasks', taskId), updates);
}

// ================== AI 耗时估算 ==================
async function getSuggestedDuration(taskTitle, taskTag = '') {
    try {
        const prompt = `请分析任务"${taskTitle}"（分类：${taskTag || '未分类'}），给出完成它大概需要多少小时。只返回一个数字（比如2.5），不要其他文字。`;
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: '你是一个任务时间估算专家。只返回数字，单位是小时，可以是小数。' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.3,
                max_tokens: 10
            })
        });
        const data = await response.json();
        const hours = parseFloat(data.choices[0].message.content);
        return isNaN(hours) || hours <= 0 ? 2 : hours;
    } catch (error) {
        console.error('AI耗时估算失败:', error);
        return 2;
    }
}

// ================== 添加任务 ==================
async function addTask(title, tag = '个人') {
    if (!title.trim()) return;
    addBtn.textContent = '⏳';
    addBtn.disabled = true;

    const suggestedHours = await getSuggestedDuration(title, tag);
    const startDate = new Date();
    const endDate = new Date(startDate);
    endDate.setHours(endDate.getHours() + suggestedHours);

    const newTask = {
        title: title,
        completed: false,
        tag: tag,
        subtasks: [],
        suggestedHours: suggestedHours,
        actualHours: suggestedHours,
        start: formatDate(startDate),
        end: formatDate(endDate),
        progress: 0,
        userId: currentUser ? currentUser.uid : 'local'
    };

    if (currentUser) {
        await saveTaskToFirestore(newTask);
        tasks.push(newTask);
    } else {
        newTask.id = 'local_' + Date.now();
        tasks.push(newTask);
    }

    renderTasks();
    if (ganttContainer.style.display !== 'none') renderGantt();

    taskInput.value = '';
    addBtn.textContent = '➕';
    addBtn.disabled = false;
}

addBtn.addEventListener('click', () => addTask(taskInput.value));
taskInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') addTask(taskInput.value);
});

// ================== 渲染任务列表 ==================
function renderTasks() {
    let filteredTasks = tasks;
    if (currentFilter !== 'all') {
        filteredTasks = tasks.filter(t => t.tag === currentFilter);
    }

    todoList.innerHTML = '';
    filteredTasks.forEach((task) => {
        const li = document.createElement('li');
        li.className = `todo-item ${task.completed ? 'completed' : ''}`;
        li.innerHTML = `
            <span class="checkbox" data-id="${task.id}">${task.completed ? '✓' : ''}</span>
            <div class="content">
                <div class="title">${task.title}</div>
                <div class="meta">
                    <span class="tag">${task.tag || '未分类'}</span>
                    <span class="time-estimate">
                        ⏱️ ${task.actualHours || task.suggestedHours || 2}h
                        ${task.actualHours && task.suggestedHours && task.actualHours !== task.suggestedHours ? 
                          `(建议 ${task.suggestedHours}h)` : ''}
                    </span>
                    ${task.subtasks && task.subtasks.length ? `<span>📎 ${task.subtasks.length}</span>` : ''}
                </div>
            </div>
            <button class="delete-btn" data-id="${task.id}">🗑️</button>
            <button class="split-btn" data-id="${task.id}">🔨</button>
        `;
        todoList.appendChild(li);
    });

    // 绑定复选框事件
    document.querySelectorAll('.checkbox').forEach(cb => {
        cb.addEventListener('click', (e) => {
            const id = e.target.dataset.id;
            const task = tasks.find(t => t.id === id);
            if (task) {
                task.completed = !task.completed;
                if (currentUser) updateTaskInFirestore(id, { completed: task.completed });
                renderTasks();
                if (ganttContainer.style.display !== 'none') renderGantt();
            }
        });
    });

    // 绑定删除事件
    document.querySelectorAll('.delete-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = e.target.dataset.id;
            tasks = tasks.filter(t => t.id !== id);
            if (currentUser) deleteTaskFromFirestore(id);
            renderTasks();
            if (ganttContainer.style.display !== 'none') renderGantt();
        });
    });

    // 绑定拆分事件
    document.querySelectorAll('.split-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const id = e.target.dataset.id;
            const task = tasks.find(t => t.id === id);
            if (!task) return;

            btn.textContent = '⏳';
            btn.disabled = true;

            const prompt = `请将任务“${task.title}”拆分成3-5个具体的子任务，用逗号分隔，不要序号。`;
            try {
                const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
                    },
                    body: JSON.stringify({
                        model: 'deepseek-chat',
                        messages: [
                            { role: 'system', content: '你是一个任务分解助手。' },
                            { role: 'user', content: prompt }
                        ],
                        temperature: 0.5,
                        max_tokens: 200
                    })
                });
                const data = await response.json();
                const subtasksStr = data.choices[0].message.content;
                const subtasks = subtasksStr.split(/[,，]/).map(s => s.trim()).filter(s => s);
                task.subtasks = subtasks;
                if (currentUser) await updateTaskInFirestore(task.id, { subtasks: task.subtasks });
                renderTasks();
            } catch (error) {
                alert('拆分失败：' + error.message);
            } finally {
                btn.textContent = '🔨';
                btn.disabled = false;
            }
        });
    });
}

// ================== 标签过滤 ==================
filters.forEach(filter => {
    filter.addEventListener('click', () => {
        filters.forEach(f => f.classList.remove('active'));
        filter.classList.add('active');
        currentFilter = filter.dataset.filter;
        renderTasks();
    });
});

// ================== 深色模式 ==================
themeToggle.addEventListener('click', () => {
    document.body.classList.toggle('dark');
    themeToggle.textContent = document.body.classList.contains('dark') ? '☀️' : '🌙';
});

// ================== 语音输入 ==================
micBtn.addEventListener('click', () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        alert('您的浏览器不支持语音输入，请使用Chrome或Edge。');
        return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.start();
    recognition.onresult = (event) => {
        const speechResult = event.results[0][0].transcript;
        taskInput.value = speechResult;
    };
    recognition.onerror = (event) => {
        alert('语音识别错误：' + event.error);
    };
});

// ================== AI排序 ==================
aiSortBtn.addEventListener('click', async () => {
    if (tasks.length === 0) {
        alert('没有任务可排序');
        return;
    }
    aiSortBtn.textContent = '🤖 思考中...';
    aiSortBtn.disabled = true;

    const taskTitles = tasks.map(t => t.title).join('\n');
    const prompt = `请根据紧急程度和重要性对以下待办事项进行排序，返回一个排好序的列表（只输出序号和任务标题，不要额外文字）：\n${taskTitles}`;

    try {
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: '你是一个任务管理助手，请简洁输出。' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.3,
                max_tokens: 500
            })
        });

        const data = await response.json();
        const sortedText = data.choices[0].message.content;

        // 简单解析
        const lines = sortedText.split('\n').filter(line => line.trim() !== '');
        const newOrder = [];
        for (let line of lines) {
            const match = line.match(/^\d+[\.\s]*(.*)/);
            if (match) {
                const title = match[1].trim();
                const foundTask = tasks.find(t => t.title.includes(title) || title.includes(t.title));
                if (foundTask) newOrder.push(foundTask);
            }
        }
        if (newOrder.length === tasks.length) {
            tasks = newOrder;
            renderTasks();
            if (ganttContainer.style.display !== 'none') renderGantt();
        } else {
            alert('AI返回格式无法解析，请重试。');
        }
    } catch (error) {
        alert('AI排序失败：' + error.message);
    } finally {
        aiSortBtn.textContent = '🤖 AI排序';
        aiSortBtn.disabled = false;
    }
});

// ================== AI饮食建议 ==================
aiSuggestBtn.addEventListener('click', async () => {
    aiSuggestBtn.textContent = '🤔 思考中...';
    aiSuggestBtn.disabled = true;

    const prompt = '给我推荐一个午餐吃什么，简单一句话。';

    try {
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: '你是一个美食助手，回答简洁。' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.8,
                max_tokens: 100
            })
        });

        const data = await response.json();
        const suggestion = data.choices[0].message.content;
        alert('🍽️ 建议：' + suggestion);
    } catch (error) {
        alert('获取建议失败：' + error.message);
    } finally {
        aiSuggestBtn.textContent = '🍽️ 午餐吃啥';
        aiSuggestBtn.disabled = false;
    }
});

// ================== AI优化排期 ==================
aiOptimizeBtn.addEventListener('click', async () => {
    if (tasks.length === 0) return;

    aiOptimizeBtn.textContent = '⏳ 优化中...';
    aiOptimizeBtn.disabled = true;

    const taskList = tasks.map(t => `- ${t.title} (建议${t.suggestedHours || 2}小时)`).join('\n');
    const prompt = `请为以下任务安排一个合理的时间线，考虑任务先后顺序（如果有依赖关系）。返回格式：每个任务一行，格式为"任务标题 | 开始日期 | 结束日期"，日期格式YYYY-MM-DD。\n\n${taskList}`;

    try {
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: '你是一个项目排期专家。返回格式要严格遵循要求。' },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.3,
                max_tokens: 1000
            })
        });

        const data = await response.json();
        const scheduleText = data.choices[0].message.content;

        const lines = scheduleText.split('\n').filter(line => line.includes('|'));
        for (let line of lines) {
            const parts = line.split('|').map(p => p.trim());
            if (parts.length >= 3) {
                const title = parts[0];
                const start = parts[1];
                const end = parts[2];
                const task = tasks.find(t => t.title.includes(title) || title.includes(t.title));
                if (task && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
                    task.start = start;
                    task.end = end;
                    if (currentUser) await updateTaskInFirestore(task.id, { start, end });
                }
            }
        }

        renderTasks();
        if (ganttContainer.style.display !== 'none') renderGantt();
    } catch (error) {
        alert('优化失败：' + error.message);
    } finally {
        aiOptimizeBtn.textContent = '⚡ AI优化排期';
        aiOptimizeBtn.disabled = false;
    }
});

// ================== 甘特图 ==================
toggleGanttBtn.addEventListener('click', () => {
    if (ganttContainer.style.display === 'none') {
        ganttContainer.style.display = 'block';
        toggleGanttBtn.textContent = '📋 隐藏甘特图';
        renderGantt();
    } else {
        ganttContainer.style.display = 'none';
        toggleGanttBtn.textContent = '📊 显示甘特图';
    }
});

function renderGantt() {
    if (!tasks.length) {
        ganttContainer.innerHTML = '<p style="padding:20px; text-align:center;">暂无任务，请先添加</p>';
        return;
    }

    ganttContainer.innerHTML = '';

    const ganttTasks = tasks.map(task => ({
        id: task.id,
        name: task.title,
        start: task.start || formatDate(new Date()),
        end: task.end || formatDate(new Date(Date.now() + 2*24*60*60*1000)),
        progress: task.completed ? 100 : (task.progress || 0),
        custom_class: task.tag,
        suggestedHours: task.suggestedHours || 2
    }));

    ganttChart = new Gantt("#ganttContainer", ganttTasks, {
        bar_height: 30,
        bar_corner_radius: 3,
        view_mode: 'Day',
        date_format: 'YYYY-MM-DD',
        readonly: false,
        popup: function(task) {
            return `
                <div style="padding:15px; min-width:200px;">
                    <strong style="font-size:16px;">${task.name}</strong><br>
                    <div style="margin-top:8px;">
                        <span style="color:#666;">📅 开始:</span> ${task.start}<br>
                        <span style="color:#666;">📅 结束:</span> ${task.end}<br>
                        <span style="color:#666;">⏱️ 建议耗时:</span> ${task.suggestedHours} 小时<br>
                        <span style="color:#666;">📊 进度:</span> ${task.progress}%
                    </div>
                    <div style="margin-top:10px; font-size:12px; color:#007aff;">
                        💡 可拖拽调整时间
                    </div>
                </div>
            `;
        },
        language: 'zh'
    });

    ganttChart.on_date_change = function(task, start, end) {
        const originalTask = tasks.find(t => t.id === task.id);
        if (originalTask) {
            originalTask.start = formatDate(new Date(start));
            originalTask.end = formatDate(new Date(end));
            const startDate = new Date(start);
            const endDate = new Date(end);
            const hoursDiff = (endDate - startDate) / (1000 * 60 * 60);
            originalTask.actualHours = Math.round(hoursDiff * 10) / 10;

            if (currentUser) {
                updateTaskInFirestore(originalTask.id, {
                    start: originalTask.start,
                    end: originalTask.end,
                    actualHours: originalTask.actualHours
                });
            }
            renderTasks();
        }
    };

    ganttChart.on_progress_change = function(task, progress) {
        const originalTask = tasks.find(t => t.id === task.id);
        if (originalTask) {
            originalTask.progress = progress;
            if (progress === 100) originalTask.completed = true;
            if (currentUser) {
                updateTaskInFirestore(originalTask.id, {
                    progress: progress,
                    completed: originalTask.completed
                });
            }
            renderTasks();
        }
    };
}

// ================== 初始化渲染 ==================
renderTasks();

// ================== PWA Service Worker 注册 ==================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(err => console.log('SW注册失败', err));
    });
}