/* ===========================================================
   团队任务看板 · 前端交互
   1. 底部选项控制面板显隐
   2. 卡片跨列拖拽（M4 再做持久化）
   3. 任务新建 / 编辑 / 删除（调 /api/tasks）
   =========================================================== */

(function () {
  'use strict';

  const workspace = document.getElementById('workspace');
  let dragging = null;
  let suppressClick = false;
  let dragOrigin = null;

  // 当前登录用户，判权限用（模板 body 上的 data-user-id）
  const currentUserId = Number(document.body.dataset.userId || 0);
  // 当前圈的圈主，圈主可以改圈里任何卡片（模板 body 上的 data-board-owner）
  const boardOwnerId = Number(document.body.dataset.boardOwner || 0);
  const isBoardOwner = boardOwnerId !== 0 && boardOwnerId === currentUserId;

  const PRIORITY_LABEL = { high: '高', medium: '中', low: '低' };
  const PRIORITY_CLASS = { high: 'chip-hi', medium: 'chip-mid', low: 'chip-low' };

  /* ---------------- 底部选项：控制面板显隐 ---------------- */
  const navButtons = Array.from(document.querySelectorAll('.nav-btn'));

  function syncEmptyState() {
    const visible = document.querySelectorAll('.panel:not(.is-hidden)').length;
    workspace.classList.toggle('all-hidden', visible === 0);
  }

  navButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const panel = document.getElementById(btn.dataset.target);
      if (!panel) return;
      const willHide = !panel.classList.contains('is-hidden');
      panel.classList.toggle('is-hidden', willHide);
      btn.classList.toggle('is-on', !willHide);
      btn.setAttribute('aria-pressed', String(!willHide));
      syncEmptyState();
    });
  });

  function showPanel(targetId) {
    const panel = document.getElementById(targetId);
    const btn = navButtons.find(function (b) { return b.dataset.target === targetId; });
    if (panel && panel.classList.contains('is-hidden')) {
      panel.classList.remove('is-hidden');
      if (btn) {
        btn.classList.add('is-on');
        btn.setAttribute('aria-pressed', 'true');
      }
      syncEmptyState();
    }
  }

  /* ---------------- 计数 ---------------- */
  function updateCounts() {
    document.querySelectorAll('.list').forEach(function (list) {
      const cards = list.querySelectorAll('.cards .card:not(.is-filtered)').length;
      const badge = list.querySelector('.list-count');
      if (badge) badge.textContent = String(cards);
    });

    const inbox = document.getElementById('panel-inbox');
    if (inbox) {
      // 待签收的 .send-card 也要算进去，只数 .mini-card 会把它们漏掉
      const shown = inbox.querySelectorAll('.mini-card, .send-card').length;
      const badge = inbox.querySelector('.count');
      if (badge) badge.textContent = String(shown);
    }
  }

  /* ---------------- 筛选（按负责人 / 优先级）与关键词搜索 ---------------- */
  const filterAssignee = document.getElementById('filter-assignee');
  const filterPriority = document.getElementById('filter-priority');
  const filterHint = document.getElementById('filter-hint');
  let searchTerm = '';
  let searchTimer = null;

  function filterIsOn() {
    return Boolean(
      (filterAssignee && filterAssignee.value) || (filterPriority && filterPriority.value)
    );
  }

  function cardMatches(card) {
    const who = card.querySelector('.who');
    const owner = who ? Number(who.dataset.userId) : 0;

    if (filterAssignee && filterAssignee.value) {
      const want = filterAssignee.value;
      if (want === 'mine') {
        if (owner !== currentUserId) return false;
      } else if (owner !== Number(want)) {
        return false;
      }
    }

    if (filterPriority && filterPriority.value) {
      const chip = card.querySelector('.chip');
      const p = chip && chip.dataset.priority ? chip.dataset.priority : '';
      if (p !== filterPriority.value) return false;
    }
    return true;
  }

  function applyFilters() {
    const filtering = filterIsOn();
    let visible = 0;

    // 只维持负责人 / 优先级筛选，搜索不再隐藏任何卡片
    document.querySelectorAll('.cards .card').forEach(function (card) {
      const show = !filtering || cardMatches(card);
      card.classList.toggle('is-filtered', !show);
      if (show) visible += 1;
    });

    updateCounts();

    if (filterHint) {
      filterHint.textContent = filtering ? '筛选中 · 共 ' + visible + ' 张' : '';
    }
  }

  if (filterAssignee) filterAssignee.addEventListener('change', applyFilters);
  if (filterPriority) filterPriority.addEventListener('change', applyFilters);

  /* ---------------- 关键词搜索（只出联想，不隐藏卡片） ---------------- */
  const searchInput = document.querySelector('.search input');

  function searchTerms() {
    if (!searchTerm) return [];
    return searchTerm
      .toLowerCase()
      .split(/\s+/)
      .filter(function (t) { return t.length > 0; });
  }

  function runSearch(value) {
    searchTerm = (value || '').trim();
    // 只更新联想列表，卡片一律不动
    renderSuggest(searchTerms());
  }

  /* ---------------- 搜索联想与卡片定位高亮 ---------------- */
  const STATUS_TEXT = { todo: '待办', doing: '进行中', done: '已完成' };

  const suggestBox = document.createElement('div');
  suggestBox.className = 'search-suggest';
  suggestBox.hidden = true;
  document.body.appendChild(suggestBox);

  let suggestItems = [];
  let suggestIndex = -1;

  function hideSuggest() {
    suggestBox.hidden = true;
    suggestItems = [];
    suggestIndex = -1;
  }

  function positionSuggest() {
    if (!searchInput) return;
    const rect = searchInput.getBoundingClientRect();
    const width = Math.max(rect.width, 280);
    const left = Math.min(rect.left, window.innerWidth - width - 12);
    suggestBox.style.left = Math.max(12, left) + 'px';
    suggestBox.style.top = (rect.bottom + 6) + 'px';
    suggestBox.style.width = width + 'px';
  }

  // 页面上所有任务卡片，按 id 去重后作为联想的数据源
  function collectTasks() {
    const map = new Map();
    document.querySelectorAll('.card').forEach(function (el) {
      const id = el.dataset.id;
      if (!id || map.has(id)) return;
      const zone = el.closest('.cards');
      const who = el.querySelector('.who');
      map.set(id, {
        id: id,
        title: ((el.querySelector('h4') || {}).textContent || '').trim(),
        status: zone ? zone.dataset.status : 'todo',
        owner: who ? (who.getAttribute('title') || '') : '',
        el: el
      });
    });
    return Array.from(map.values());
  }

  function renderSuggest(terms) {
    if (!terms.length) {
      hideSuggest();
      return;
    }

    suggestItems = collectTasks().filter(function (t) {
      const text = (t.title + ' ' + t.owner).toLowerCase();
      return terms.every(function (k) { return text.indexOf(k) !== -1; });
    }).slice(0, 8);

    if (!suggestItems.length) {
      hideSuggest();
      return;
    }

    suggestBox.innerHTML = '';
    suggestItems.forEach(function (t, i) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'suggest-item';

      const dot = document.createElement('span');
      dot.className = 'suggest-dot is-' + (t.status || 'todo');
      row.appendChild(dot);

      const name = document.createElement('span');
      name.className = 'suggest-title';
      name.textContent = t.title;
      row.appendChild(name);

      const meta = document.createElement('span');
      meta.className = 'suggest-meta';
      meta.textContent = STATUS_TEXT[t.status] || '';
      row.appendChild(meta);

      // 用 mousedown 抢在 input 失焦之前，否则下拉先被关掉就点不着了
      row.addEventListener('mousedown', function (e) {
        e.preventDefault();
        goToTask(i);
      });

      suggestBox.appendChild(row);
    });

    suggestIndex = -1;
    positionSuggest();
    suggestBox.hidden = false;
  }

  function syncSuggestActive() {
    Array.from(suggestBox.children).forEach(function (row, i) {
      row.classList.toggle('is-active', i === suggestIndex);
    });
    const active = suggestBox.children[suggestIndex];
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  // 高亮保持 3 分钟，时间到了自动撤掉
  const HIT_KEEP_MS = 3 * 60 * 1000;

  function clearHit() {
    document.querySelectorAll('.is-hit').forEach(function (el) {
      clearTimeout(el._hitTimer);
      el.classList.remove('is-hit');
    });
  }

  function highlightTask(el) {
    if (!el) return;
    // 同时只亮一个，点新的一条就把上一条熄掉
    clearHit();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    void el.offsetWidth; // 强制回流，让入场动画能重新播
    el.classList.add('is-hit');
    el._hitTimer = setTimeout(function () { el.classList.remove('is-hit'); }, HIT_KEEP_MS);
  }

  function goToTask(index) {
    const item = suggestItems[index];
    if (!item) return;

    hideSuggest();
    if (searchInput) searchInput.blur();

    // 卡片所在面板被底部开关关掉的话，先打开
    const panel = item.el.closest('.panel');
    if (panel && panel.classList.contains('is-hidden')) showPanel(panel.id);

    // 负责人/优先级筛选把卡片藏起来了就先清掉
    if (item.el.classList.contains('is-filtered')) {
      if (filterAssignee) filterAssignee.value = '';
      if (filterPriority) filterPriority.value = '';
      applyFilters();
    }

    highlightTask(item.el);
  }

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      // 输入停下来再过滤，免得每敲一个字就全量扫一遍
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { runSearch(searchInput.value); }, 140);
    });

    // 点原生 × 清空时不会触发 input
    searchInput.addEventListener('search', function () { runSearch(searchInput.value); });

    searchInput.addEventListener('keydown', function (e) {
      if (!suggestBox.hidden && suggestItems.length) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          suggestIndex = (suggestIndex + 1) % suggestItems.length;
          syncSuggestActive();
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          suggestIndex = suggestIndex <= 0 ? suggestItems.length - 1 : suggestIndex - 1;
          syncSuggestActive();
          return;
        }
        if (e.key === 'Enter' && suggestIndex >= 0) {
          e.preventDefault();
          goToTask(suggestIndex);
          return;
        }
      }

      if (e.key !== 'Escape') return;
      if (!suggestBox.hidden) {
        e.preventDefault();
        hideSuggest();
        return;
      }
      searchInput.value = '';
      runSearch('');
    });

    document.addEventListener('click', function (e) {
      if (suggestBox.hidden) return;
      if (suggestBox.contains(e.target) || searchInput.contains(e.target)) return;
      hideSuggest();
    });

    window.addEventListener('resize', function () {
      if (!suggestBox.hidden) positionSuggest();
    });
  }

  /* ---------------- 拖拽（落位即持久化） ---------------- */
  function findDropTarget(y, zone) {
    const items = Array.from(zone.querySelectorAll('.card:not(.dragging):not(.is-filtered)'));
    let closest = null;
    let closestOffset = Number.NEGATIVE_INFINITY;

    items.forEach(function (child) {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closestOffset) {
        closestOffset = offset;
        closest = child;
      }
    });
    return closest;
  }

  function zoneOf(status) {
    return document.querySelector('.cards[data-status="' + status + '"]');
  }

  function columnIds(status) {
    const zone = zoneOf(status);
    if (!zone) return [];
    return Array.from(zone.querySelectorAll('.card')).map(function (c) {
      return Number(c.dataset.id);
    });
  }

  function rollbackDrag(card, origin) {
    if (!card || !origin || !origin.parent) return;
    if (origin.next && origin.next.parentNode === origin.parent) {
      origin.parent.insertBefore(card, origin.next);
    } else {
      origin.parent.appendChild(card);
    }
    card.classList.toggle('is-done', origin.status === 'done');
    updateCounts();
    applyFilters();
  }

  function persistMove(card, newStatus) {
    const origin = dragOrigin;
    const oldStatus = origin ? origin.status : newStatus;
    const columns = [];

    // 跨列时起点列也要重排：少了一张，后面的往前挪
    if (oldStatus !== newStatus) {
      columns.push({ status: oldStatus, ids: columnIds(oldStatus) });
    }
    columns.push({ status: newStatus, ids: columnIds(newStatus) });

    apiFetch('/api/tasks/reorder', { method: 'PUT', body: { columns: columns } })
      .then(function (res) {
        if (!res) return;

        const skipped = (res.data && res.data.skipped) || [];
        if (res.code !== 0) {
          toast(res.msg || '位置保存失败', 'error');
          rollbackDrag(card, origin);
          return;
        }
        if (skipped.length) {
          // 有的卡片不让动，界面和服务端已经不一致，刷新最稳
          toast(skipped[0].reason + '，正在刷新', 'error');
          setTimeout(function () { window.location.reload(); }, 900);
          return;
        }
        card.classList.toggle('is-done', newStatus === 'done');
        applyFilters();
      })
      .catch(function () {
        toast('网络异常，位置没保存，已还原', 'error');
        rollbackDrag(card, origin);
      });
  }

  document.addEventListener('dragstart', function (e) {
    const card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    // 批量管理模式下不拖拽，避免和勾选冲突
    const list = card.closest('.list');
    if (list && list.classList.contains('is-batch')) {
      e.preventDefault();
      return;
    }
    dragging = card;
    // 记住落点之前的位置，后端拒绝时按这个回滚
    dragOrigin = {
      parent: card.parentNode,
      next: card.nextElementSibling,
      status: card.closest('.cards').dataset.status
    };
    card.classList.add('dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', (card.querySelector('h4') || {}).textContent || '');
    }
  });

  document.addEventListener('dragend', function () {
    if (dragging) dragging.classList.remove('dragging');
    dragging = null;
    document.querySelectorAll('.cards').forEach(function (z) {
      z.classList.remove('drag-over');
    });
    updateCounts();
    // 拖完浏览器会补一次 click，短暂屏蔽，避免误开弹窗
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 150);
  });

  document.querySelectorAll('.cards').forEach(function (zone) {
    zone.addEventListener('dragover', function (e) {
      if (!dragging) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragleave', function (e) {
      if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
    });

    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('drag-over');
      if (!dragging) return;

      const after = findDropTarget(e.clientY, zone);
      if (after) zone.insertBefore(dragging, after);
      else zone.appendChild(dragging);

      const status = zone.dataset.status;
      dragging.classList.toggle('is-done', status === 'done');
      updateCounts();
      persistMove(dragging, status);
    });
  });

  /* ---------------- 轻提示 ---------------- */
  let toastTimer = null;

  function toast(text, type) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.className = 'toast is-on' + (type ? ' is-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  /* ---------------- 统一请求封装：401 与异常响应集中处理 ---------------- */
  function apiFetch(url, options) {
    const opts = Object.assign({}, options);
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body);
    }
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});

    return fetch(url, opts)
      .then(function (res) {
        return res.json().catch(function () {
          return { code: -1, msg: '服务返回的内容解析不了，看看后端是不是报错了' };
        });
      })
      .then(function (data) {
        if (data.code === 401) {
          toast('登录已过期，正在跳转登录页…', 'error');
          setTimeout(function () { window.location.href = '/login'; }, 700);
          return null;
        }
        return data;
      });
  }

  /* ---------------- 任务弹窗 ---------------- */
  const modal = document.getElementById('task-modal');
  const tfForm = document.getElementById('task-form');
  const tfTitle = document.getElementById('tf-title');
  const tfTitleInput = document.getElementById('tf-title-input');
  const tfDesc = document.getElementById('tf-desc');
  const tfAssignee = document.getElementById('tf-assignee');
  const tfPriority = document.getElementById('tf-priority');
  const tfStatus = document.getElementById('tf-status');
  const tfDue = document.getElementById('tf-due');
  const tfNote = document.getElementById('tf-note');
  const tfNoteField = document.getElementById('tf-note-field');
  const tfAssigneeLabel = document.getElementById('tf-assignee-label');
  const tfAssigneeNone = document.getElementById('tf-assignee-none');
  const tfMsg = document.getElementById('tf-msg');
  const tfLock = document.getElementById('tf-lock');
  const tfSave = document.getElementById('tf-save');
  const tfDelete = document.getElementById('tf-delete');
  const tfTitleField = tfTitleInput ? tfTitleInput.closest('.field') : null;
  // 发送场景不显示"状态"：签收后统一进待办，选了也不生效
  const tfStatusField = tfStatus ? tfStatus.closest('.field') : null;
  const tfInputs = [tfTitleInput, tfDesc, tfAssignee, tfPriority, tfStatus, tfDue];

  let currentTaskId = null;
  // task = 普通新建/编辑；send = 制作卡片发给别人；send-edit = 改已发出的卡片
  let modalMode = 'task';
  let editingSendId = null;
  // 新建任务时默认负责人＝当前登录用户（模板里已经 selected）
  const defaultAssignee = tfAssignee ? tfAssignee.value : '';

  function setTfMsg(text, type) {
    if (!tfMsg) return;
    tfMsg.textContent = text || '';
    tfMsg.className = 'tf-msg' + (type ? ' is-' + type : '');
  }

  function openModal(task, presetStatus, mode, sendId) {
    if (!modal) return;
    currentTaskId = task && task.id ? Number(task.id) : null;
    modalMode = mode || 'task';
    editingSendId = sendId || null;

    const isSend = modalMode === 'send' || modalMode === 'send-edit';
    // 负责人是别人时只读；圈主例外，本圈任何卡片都能改
    const readOnly = modalMode === 'task'
      && !isBoardOwner
      && !!(task && task.assignee && Number(task.assignee.id) !== currentUserId);

    let titleText = task ? '编辑任务' : '新建任务';
    if (readOnly) titleText = '查看任务';
    if (modalMode === 'send') titleText = '制作卡片';
    if (modalMode === 'send-edit') titleText = '修改已发送的卡片';

    tfTitle.textContent = titleText;
    tfTitleInput.value = task ? task.title : '';
    tfDesc.value = task && task.description ? task.description : '';
    // 发送模式下不预填自己，必须手动选接收人
    tfAssignee.value = task ? (task.assignee ? String(task.assignee.id) : '')
      : (isSend ? '' : defaultAssignee);
    tfPriority.value = task ? task.priority : 'medium';
    tfStatus.value = task ? task.status : (presetStatus || 'todo');
    tfDue.value = task && task.due_date ? task.due_date : '';

    // 附言只有发送场景才有意义
    if (tfNoteField) tfNoteField.hidden = !isSend;
    if (tfNote) tfNote.value = task && task.note ? task.note : '';
    if (tfStatusField) tfStatusField.hidden = isSend;

    // 发送模式下面向的是"发给谁"，空选项换成提示文案（真正拦截在提交时）
    if (tfAssigneeLabel) tfAssigneeLabel.textContent = isSend ? '发给' : '负责人';
    if (tfAssigneeNone) {
      tfAssigneeNone.textContent = isSend ? '请选择接收人' : '暂不分配';
    }

    tfTitleField.classList.remove('is-invalid');
    tfInputs.forEach(function (el) { if (el) el.disabled = readOnly; });

    tfDelete.hidden = isSend || !task || readOnly;
    tfDelete.disabled = false;
    tfSave.hidden = readOnly;
    tfSave.disabled = false;
    tfSave.textContent = modalMode === 'send' ? '发送' : '保存';

    if (tfLock) {
      tfLock.hidden = !readOnly;
      tfLock.textContent = readOnly
        ? '这个任务由 ' + (task.assignee.label || ('用户#' + task.assignee.id)) + ' 负责，只有他能修改。'
        : '';
    }

    setTfMsg('');
    modal.hidden = false;
    if (!readOnly) tfTitleInput.focus();
  }

  function closeModal() {
    modal.hidden = true;
    currentTaskId = null;
  }

  function cardEl(task) {
    const card = document.createElement('article');
    card.className = 'card' + (task.status === 'done' ? ' is-done' : '');
    card.draggable = true;
    card.dataset.id = task.id;

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'card-check';
    check.setAttribute('aria-label', '选择任务');
    card.appendChild(check);

    const title = document.createElement('h4');
    title.textContent = task.title;
    card.appendChild(title);

    if (task.description) {
      const desc = document.createElement('p');
      desc.textContent = task.description;
      card.appendChild(desc);
    }

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const chip = document.createElement('span');
    chip.className = 'chip ' + (PRIORITY_CLASS[task.priority] || 'chip-low');
    chip.dataset.priority = task.priority;
    chip.textContent = PRIORITY_LABEL[task.priority] || task.priority;
    meta.appendChild(chip);

    if (task.assignee) {
      const who = document.createElement('span');
      who.className = 'who';
      who.title = task.assignee.label;
      who.dataset.userId = task.assignee.id;
      who.style.background = task.assignee.color;
      who.textContent = task.assignee.initial;
      meta.appendChild(who);
    }

    const due = document.createElement('span');
    due.className = 'due';
    due.dataset.date = task.due_date || '';
    due.textContent = task.due_date ? task.due_date.slice(5) : '未定';
    meta.appendChild(due);

    card.appendChild(meta);
    return card;
  }

  function placeCard(task) {
    const old = document.querySelector('.card[data-id="' + task.id + '"]');
    if (old) old.remove();
    const zone = document.querySelector('.cards[data-status="' + task.status + '"]');
    if (zone) {
      const card = cardEl(task);
      const list = zone.closest('.list');
      if (list && list.classList.contains('is-batch')) card.draggable = false;
      zone.appendChild(card);
      if (list) syncBatchBar(list);
    }
    updateCounts();
    applyFilters();
  }

  function taskFromCard(card) {
    const zone = card.closest('.cards');
    const chip = card.querySelector('.chip');
    const who = card.querySelector('.who');
    const due = card.querySelector('.due');
    const desc = card.querySelector('p');
    return {
      id: Number(card.dataset.id),
      title: card.querySelector('h4').textContent,
      description: desc ? desc.textContent : '',
      status: zone ? zone.dataset.status : 'todo',
      priority: chip && chip.dataset.priority ? chip.dataset.priority : 'medium',
      assignee: who ? { id: Number(who.dataset.userId), label: who.title || '' } : null,
      due_date: due && due.dataset.date ? due.dataset.date : null
    };
  }

  function saveTask() {
    const payload = {
      title: tfTitleInput.value.trim(),
      description: tfDesc.value.trim(),
      status: tfStatus.value,
      priority: tfPriority.value,
      assignee_id: tfAssignee.value ? Number(tfAssignee.value) : null,
      due_date: tfDue.value || null
    };

    if (!payload.title) {
      tfTitleField.classList.add('is-invalid');
      document.getElementById('tf-err-title').textContent = '标题不能为空';
      tfTitleInput.focus();
      return;
    }
    tfTitleField.classList.remove('is-invalid');

    // 制作 / 修改已发送卡片走投递接口，负责人必填
    if (modalMode === 'send' || modalMode === 'send-edit') {
      if (!payload.assignee_id) {
        setTfMsg('必须选择负责人才能发送', 'error');
        if (tfAssignee) tfAssignee.focus();
        return;
      }

      const creating = modalMode === 'send';
      const sentBody = {
        title: payload.title,
        description: payload.description,
        priority: payload.priority,
        due_date: payload.due_date,
        receiver_id: payload.assignee_id,
        note: tfNote ? tfNote.value.trim() : ''
      };

      tfSave.disabled = true;
      tfSave.textContent = creating ? '发送中…' : '保存中…';
      setTfMsg(creating ? '正在发送…' : '正在保存…');

      apiFetch(creating ? '/api/cards' : '/api/cards/' + editingSendId, {
        method: creating ? 'POST' : 'PATCH',
        body: sentBody
      })
        .then(function (res) {
          tfSave.disabled = false;
          tfSave.textContent = creating ? '发送' : '保存';
          if (!res) return;
          if (res.code !== 0) {
            setTfMsg(res.msg || (creating ? '发送失败' : '保存失败'), 'error');
            return;
          }
          toast(res.msg || (creating ? '已发送' : '已更新'), 'ok');
          closeModal();
          setTimeout(function () { window.location.reload(); }, 500);
        })
        .catch(function () {
          tfSave.disabled = false;
          tfSave.textContent = creating ? '发送' : '保存';
          setTfMsg('网络异常，请检查服务是否启动', 'error');
        });
      return;
    }

    const isEdit = currentTaskId !== null;
    tfSave.disabled = true;
    tfSave.textContent = '保存中…';
    setTfMsg('正在保存…');

    apiFetch(isEdit ? '/api/tasks/' + currentTaskId : '/api/tasks', {
      method: isEdit ? 'PATCH' : 'POST',
      body: payload
    })
      .then(function (res) {
        tfSave.disabled = false;
        tfSave.textContent = '保存';
        if (!res) return;
        if (res.code !== 0) {
          setTfMsg(res.msg || '保存失败', 'error');
          return;
        }
        placeCard(res.data);
        toast(res.msg || '已保存', 'ok');
        closeModal();
      })
      .catch(function () {
        tfSave.disabled = false;
        tfSave.textContent = '保存';
        setTfMsg('网络异常，保存失败，请检查服务是否启动', 'error');
      });
  }

  function removeTask() {
    if (currentTaskId === null) return;
    if (!window.confirm('确定删除这个任务吗？删除后不可恢复。')) return;

    tfDelete.disabled = true;
    tfDelete.textContent = '删除中…';

    apiFetch('/api/tasks/' + currentTaskId, { method: 'DELETE' })
      .then(function (res) {
        tfDelete.disabled = false;
        tfDelete.textContent = '删除';
        if (!res) return;
        if (res.code !== 0) {
          setTfMsg(res.msg || '删除失败', 'error');
          return;
        }
        const card = document.querySelector('.card[data-id="' + currentTaskId + '"]');
        if (card) card.remove();
        updateCounts();
        toast('已删除', 'ok');
        closeModal();
      })
      .catch(function () {
        tfDelete.disabled = false;
        tfDelete.textContent = '删除';
        setTfMsg('网络异常，删除失败', 'error');
      });
  }

  if (tfForm) {
    tfForm.addEventListener('submit', function (e) {
      e.preventDefault();
      saveTask();
    });
  }

  if (tfDelete) tfDelete.addEventListener('click', removeTask);
  if (document.getElementById('tf-close')) {
    document.getElementById('tf-close').addEventListener('click', closeModal);
  }

  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) closeModal();
    });
  }

  if (tfTitleInput) {
    tfTitleInput.addEventListener('input', function () {
      if (tfTitleField.classList.contains('is-invalid')) tfTitleField.classList.remove('is-invalid');
    });
  }

  /* ---------------- 卡片点击打开编辑 ---------------- */
  document.addEventListener('click', function (e) {
    if (suppressClick) return;
    // 点复选框只做勾选，不弹编辑窗
    if (e.target.closest && e.target.closest('.card-check')) return;
    const card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    // 批量管理模式下点卡片不弹编辑窗
    const list = card.closest('.list');
    if (list && list.classList.contains('is-batch')) return;
    const id = card.dataset.id;
    if (!id) return;
    openModal(taskFromCard(card));
  });

  /* ---------------- 新建入口 ---------------- */
  document.querySelectorAll('.add-card').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const list = btn.closest('.list');
      openModal(null, list ? list.dataset.status : 'todo');
    });
  });

  const createBtn = document.getElementById('btn-create');
  if (createBtn) {
    createBtn.addEventListener('click', function () {
      showPanel('panel-board');
      openModal(null, 'todo');
    });
  }

  const gotoBtn = document.getElementById('hero-goto');
  if (gotoBtn) {
    gotoBtn.addEventListener('click', function () {
      showPanel('panel-board');
    });
  }

  const heroClose = document.querySelector('.hero-close');
  const heroCard = document.querySelector('.hero-card');
  if (heroClose && heroCard) {
    heroClose.addEventListener('click', function () {
      heroCard.style.transition = 'opacity .18s, transform .18s';
      heroCard.style.opacity = '0';
      heroCard.style.transform = 'scale(.98)';
      setTimeout(function () { heroCard.remove(); }, 180);
    });
  }

  /* ---------------- 协作圈成员浮层 ---------------- */
  const boardMenuBtn = document.getElementById('board-menu-btn');
  const boardPopover = document.getElementById('board-popover');
  const bpMembers = document.getElementById('bp-members');
  const bpCount = document.getElementById('bp-count');
  const bpInvite = document.getElementById('bp-invite');
  const bpCode = document.getElementById('bp-code');
  const bpCopy = document.getElementById('bp-copy');
  const bpAdd = document.getElementById('bp-add');
  const bpAddInput = document.getElementById('bp-add-input');
  const bpMsg = document.getElementById('bp-msg');

  function setBpMsg(text, type) {
    if (!bpMsg) return;
    bpMsg.textContent = text || '';
    bpMsg.className = 'bp-msg' + (type ? ' is-' + type : '');
  }

  function renderBoard(data) {
    if (!bpMembers) return;
    bpCount.textContent = data.members.length + ' 人';
    bpMembers.innerHTML = '';

    data.members.forEach(function (m) {
      const li = document.createElement('li');
      li.className = 'bp-member';

      const av = document.createElement('span');
      av.className = 'bp-avatar';
      av.style.background = m.color;
      av.textContent = m.initial;
      li.appendChild(av);

      const info = document.createElement('div');
      info.className = 'bp-info';
      const name = document.createElement('strong');
      name.textContent = m.label;
      info.appendChild(name);
      const role = document.createElement('span');
      role.className = 'bp-role' + (m.role === 'owner' ? ' is-owner' : '');
      role.textContent = m.role === 'owner' ? '圈主' : '成员';
      info.appendChild(role);
      li.appendChild(info);

      if (data.is_owner && m.role !== 'owner') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'bp-remove';
        rm.textContent = '移除';
        rm.addEventListener('click', function () { removeMember(m); });
        li.appendChild(rm);
      }

      bpMembers.appendChild(li);
    });

    // 邀请码和添加框只给圈主
    if (bpInvite) bpInvite.hidden = !data.is_owner;
    if (bpAdd) bpAdd.hidden = !data.is_owner;
    if (data.is_owner && bpCode) bpCode.textContent = data.invite_code || '';
  }

  function loadBoard() {
    apiFetch('/api/board')
      .then(function (res) {
        if (!res) return;
        if (res.code !== 0) { setBpMsg(res.msg || '加载失败', 'error'); return; }
        renderBoard(res.data);
      })
      .catch(function () { setBpMsg('网络异常，加载失败', 'error'); });
  }

  function removeMember(m) {
    if (!window.confirm('把 ' + m.label + ' 移出协作圈？他负责的任务会退回未分配。')) return;
    apiFetch('/api/board/members/' + m.id, { method: 'DELETE' })
      .then(function (res) {
        if (!res) return;
        if (res.code !== 0) { setBpMsg(res.msg || '移除失败', 'error'); return; }
        renderBoard(res.data);
        setBpMsg(res.msg, 'ok');
        // 任务负责人被清空了，刷新一次让看板同步
        setTimeout(function () { window.location.reload(); }, 700);
      })
      .catch(function () { setBpMsg('网络异常，移除失败', 'error'); });
  }

  /* 两个 ⋯ 各自管一个浮层：看板管制作/追踪/成员，收件箱只管收进来的卡片 */
  const inboxMenuBtn = document.getElementById('inbox-menu-btn');
  const inboxPopover = document.getElementById('inbox-popover');
  const ipCount = document.getElementById('ip-count');
  const ipMsg = document.getElementById('ip-msg');
  const btnAcceptAll = document.getElementById('btn-accept-all');

  let popoverAnchor = null;
  let activePopover = null;

  function setIpMsg(text, type) {
    if (!ipMsg) return;
    ipMsg.textContent = text || '';
    ipMsg.className = 'bp-msg' + (type ? ' is-' + type : '');
  }

  // 浮层是 position: fixed，按触发按钮的实时位置摆，别越出窗口
  function positionPopover(popover, btn) {
    if (!popover || !btn) return;
    const rect = btn.getBoundingClientRect();
    const width = popover.offsetWidth || 268;
    let left = rect.right - width;
    if (left < 8) left = 8;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    popover.style.left = left + 'px';
    popover.style.top = rect.bottom + 6 + 'px';
  }

  function closeActivePopover() {
    if (activePopover) activePopover.hidden = true;
    if (popoverAnchor) popoverAnchor.setAttribute('aria-expanded', 'false');
    activePopover = null;
    popoverAnchor = null;
  }

  function togglePopover(popover, btn) {
    if (!popover || !btn) return;
    // 同一个按钮再点一次就收起
    if (!popover.hidden && popoverAnchor === btn) {
      closeActivePopover();
      return;
    }
    // 另一个浮层开着的话先关掉，保证同时只开一个
    closeActivePopover();

    popover.hidden = false;
    activePopover = popover;
    popoverAnchor = btn;
    btn.setAttribute('aria-expanded', 'true');
    positionPopover(popover, btn);
    return popover;
  }

  if (boardMenuBtn && boardPopover) {
    boardMenuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (togglePopover(boardPopover, boardMenuBtn)) {
        setBpMsg('');
        loadBoard();
      }
    });
  }

  if (inboxMenuBtn && inboxPopover) {
    inboxMenuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (togglePopover(inboxPopover, inboxMenuBtn)) {
        setIpMsg('');
        // 待签收数量以页面上的卡片为准，跟签收后的状态保持一致
        const pending = document.querySelectorAll('.btn-accept').length;
        if (ipCount) ipCount.textContent = pending + ' 张待签收';
        if (btnAcceptAll) btnAcceptAll.disabled = pending === 0;
      }
    });
  }

  document.addEventListener('click', function (e) {
    if (!activePopover) return;
    if (activePopover.contains(e.target)) return;
    if (popoverAnchor && popoverAnchor.contains(e.target)) return;
    closeActivePopover();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    closeActivePopover();
  });

  window.addEventListener('resize', function () {
    if (!activePopover || activePopover.hidden || !popoverAnchor) return;
    positionPopover(activePopover, popoverAnchor);
  });

  // 收件箱 ⋯ 里的「全部签收」
  if (btnAcceptAll) {
    btnAcceptAll.addEventListener('click', function () {
      const pending = document.querySelectorAll('.btn-accept').length;
      if (!pending) {
        setIpMsg('没有待签收的卡片', 'error');
        return;
      }
      if (!window.confirm('把这 ' + pending + ' 张待签收的卡片全部签收？签收后会进看板待办列。')) return;

      btnAcceptAll.disabled = true;
      setIpMsg('签收中…');

      apiFetch('/api/cards/accept-all', { method: 'POST' })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) {
            btnAcceptAll.disabled = false;
            setIpMsg(res.msg || '签收失败', 'error');
            return;
          }
          toast(res.msg || '已全部签收', 'ok');
          setTimeout(function () { window.location.reload(); }, 600);
        })
        .catch(function () {
          btnAcceptAll.disabled = false;
          setIpMsg('网络异常，签收失败', 'error');
        });
    });
  }

  if (bpAdd) {
    const addBtn = bpAdd.querySelector('button');
    bpAdd.addEventListener('submit', function (e) {
      e.preventDefault();
      const value = bpAddInput ? bpAddInput.value.trim() : '';
      if (!value) { setBpMsg('填一下要加的人，格式 用户名#ID', 'error'); return; }

      addBtn.disabled = true;
      apiFetch('/api/board/members', {
        method: 'POST',
        body: { user_id: value }
      })
        .then(function (res) {
          addBtn.disabled = false;
          if (!res) return;
          if (res.code !== 0) { setBpMsg(res.msg || '添加失败', 'error'); return; }
          bpAddInput.value = '';
          renderBoard(res.data);
          setBpMsg(res.msg, 'ok');
        })
        .catch(function () {
          addBtn.disabled = false;
          setBpMsg('网络异常，添加失败', 'error');
        });
    });
  }

  if (bpCopy) {
    bpCopy.addEventListener('click', function () {
      const code = bpCode ? bpCode.textContent : '';
      if (!code) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code)
          .then(function () { setBpMsg('邀请码已复制', 'ok'); })
          .catch(function () { setBpMsg('复制失败，手动选中复制吧', 'error'); });
      } else {
        setBpMsg('当前浏览器不支持自动复制：' + code, '');
      }
    });
  }

  /* ---------------- 列批量管理（只做批量删除） ---------------- */
  function pickedCards(list) {
    return Array.from(list.querySelectorAll('.card-check:checked')).map(function (cb) {
      return cb.closest('.card');
    });
  }

  function syncBatchBar(list) {
    const bar = list.querySelector('.batch-bar');
    if (!bar) return;
    const picked = pickedCards(list);
    const total = list.querySelectorAll('.cards .card').length;

    bar.querySelector('.batch-count').textContent = '已选 ' + picked.length + ' 项';
    bar.querySelector('.batch-del').disabled = picked.length === 0;
    bar.querySelector('.batch-all').textContent =
      picked.length > 0 && picked.length === total ? '取消全选' : '全选';

    list.querySelectorAll('.card').forEach(function (card) {
      const cb = card.querySelector('.card-check');
      card.classList.toggle('is-picked', !!(cb && cb.checked));
    });
  }

  function enterBatch(list, on) {
    if (!list) return;
    list.classList.toggle('is-batch', on);
    const bar = list.querySelector('.batch-bar');
    if (bar) bar.hidden = !on;
    if (!on) {
      list.querySelectorAll('.card-check').forEach(function (cb) { cb.checked = false; });
    }
    // 批量模式下关掉拖拽
    list.querySelectorAll('.card').forEach(function (card) { card.draggable = !on; });
    syncBatchBar(list);
  }

  document.querySelectorAll('.list-menu').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      const list = btn.closest('.list');
      if (list) enterBatch(list, !list.classList.contains('is-batch'));
    });
  });

  document.querySelectorAll('.list').forEach(function (list) {
    const bar = list.querySelector('.batch-bar');
    if (!bar) return;

    list.addEventListener('change', function (e) {
      if (e.target.classList && e.target.classList.contains('card-check')) syncBatchBar(list);
    });

    bar.querySelector('.batch-all').addEventListener('click', function () {
      const boxes = Array.from(list.querySelectorAll('.card-check'));
      const allOn = boxes.length > 0 && boxes.every(function (cb) { return cb.checked; });
      boxes.forEach(function (cb) { cb.checked = !allOn; });
      syncBatchBar(list);
    });

    bar.querySelector('.batch-cancel').addEventListener('click', function () {
      enterBatch(list, false);
    });

    bar.querySelector('.batch-del').addEventListener('click', function () {
      const cards = pickedCards(list);
      if (!cards.length) return;
      if (!window.confirm('删除选中的 ' + cards.length + ' 个任务？删除后不可恢复。')) return;

      const ids = cards.map(function (c) { return Number(c.dataset.id); });
      const delBtn = bar.querySelector('.batch-del');
      delBtn.disabled = true;

      apiFetch('/api/tasks/batch', {
        method: 'DELETE',
        body: { ids: ids }
      })
        .then(function (res) {
          delBtn.disabled = false;
          if (!res) return;
          if (res.code !== 0) { toast(res.msg || '删除失败', 'error'); return; }

          (res.data.deleted || []).forEach(function (id) {
            const card = document.querySelector('.card[data-id="' + id + '"]');
            if (card) card.remove();
          });
          updateCounts();
          enterBatch(list, false);
          toast(res.msg || '已删除', 'ok');
        })
        .catch(function () {
          delBtn.disabled = false;
          toast('网络异常，删除失败', 'error');
        });
    });
  });

  /* ---------------- 邀请码加入协作圈 ---------------- */
  const joinForm = document.getElementById('join-form');
  if (joinForm) {
    joinForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const input = document.getElementById('join-code');
      const msg = document.getElementById('join-msg');
      const code = input ? input.value.trim() : '';
      if (!code) {
        msg.textContent = '先填邀请码';
        msg.className = 'join-msg is-error';
        return;
      }

      apiFetch('/api/board/join', {
        method: 'POST',
        body: { invite_code: code }
      })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) {
            msg.textContent = res.msg || '加入失败';
            msg.className = 'join-msg is-error';
            return;
          }
          msg.textContent = res.msg;
          msg.className = 'join-msg is-ok';
          setTimeout(function () { window.location.reload(); }, 600);
        })
        .catch(function () {
          msg.textContent = '网络异常，加入失败';
          msg.className = 'join-msg is-error';
        });
    });
  }

  /* ---------------- 卡片投递：制作、追踪、签收 ---------------- */
  const btnMakeCard = document.getElementById('btn-make-card');
  const btnTrackCards = document.getElementById('btn-track-cards');
  const trackModal = document.getElementById('track-modal');
  const trackList = document.getElementById('track-list');
  const trackClose = document.getElementById('track-close');

  let sentCache = [];

  function closeTrack() {
    if (trackModal) trackModal.hidden = true;
  }

  function renderTrack() {
    if (!trackList) return;
    trackList.innerHTML = '';

    if (!sentCache.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '还没有发出去的卡片';
      trackList.appendChild(p);
      return;
    }

    sentCache.forEach(function (item, i) {
      const row = document.createElement('article');
      row.className = 'track-row';

      const head = document.createElement('div');
      head.className = 'track-head';

      const title = document.createElement('strong');
      title.textContent = item.task ? item.task.title : '（卡片已删除）';
      head.appendChild(title);

      const badge = document.createElement('span');
      badge.className = 'track-badge is-' + item.status;
      badge.textContent = item.status_label;
      head.appendChild(badge);
      row.appendChild(head);

      const meta = document.createElement('div');
      meta.className = 'track-meta';
      meta.textContent = '发给 ' + (item.receiver ? item.receiver.label : '-')
        + ' · ' + item.sent_at
        + (item.accepted_at ? ' · 签收于 ' + item.accepted_at : '');
      row.appendChild(meta);

      if (item.status === 'pending' && item.task) {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'track-edit';
        edit.textContent = '修改';
        edit.addEventListener('click', function () { editSent(i); });
        row.appendChild(edit);
      }

      trackList.appendChild(row);
    });
  }

  function openTrack() {
    if (!trackModal) return;
    trackModal.hidden = false;
    trackList.innerHTML = '<p class="muted">加载中…</p>';

    apiFetch('/api/cards/sent')
      .then(function (res) {
        if (!res) return;
        if (res.code !== 0) {
          trackList.innerHTML = '<p class="muted">' + (res.msg || '加载失败') + '</p>';
          return;
        }
        sentCache = res.data || [];
        renderTrack();
      })
      .catch(function () {
        trackList.innerHTML = '<p class="muted">网络异常，加载失败</p>';
      });
  }

  function editSent(index) {
    const item = sentCache[index];
    if (!item || !item.task) return;
    closeTrack();
    openModal(
      {
        id: item.task.id,
        title: item.task.title,
        description: item.task.description,
        status: item.task.status,
        priority: item.task.priority,
        assignee: item.receiver,
        due_date: item.task.due_date,
        note: item.note
      },
      'todo',
      'send-edit',
      item.send_id
    );
  }

  if (btnMakeCard) {
    btnMakeCard.addEventListener('click', function () {
      closeActivePopover();
      openModal(null, 'todo', 'send');
    });
  }

  if (btnTrackCards) {
    btnTrackCards.addEventListener('click', function () {
      closeActivePopover();
      openTrack();
    });
  }

  if (trackClose) trackClose.addEventListener('click', closeTrack);

  if (trackModal) {
    trackModal.addEventListener('click', function (e) {
      if (e.target === trackModal) closeTrack();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !trackModal.hidden) closeTrack();
    });
  }

  // 收件箱里点签收
  document.querySelectorAll('.btn-accept').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const sendId = btn.dataset.sendId;
      if (!sendId) return;

      btn.disabled = true;
      btn.textContent = '签收中…';

      apiFetch('/api/cards/' + sendId + '/accept', { method: 'POST' })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) {
            toast(res.msg || '签收失败', 'error');
            btn.disabled = false;
            btn.textContent = '签收';
            return;
          }
          toast(res.msg || '已签收', 'ok');
          setTimeout(function () { window.location.reload(); }, 500);
        })
        .catch(function () {
          toast('网络异常，签收失败', 'error');
          btn.disabled = false;
          btn.textContent = '签收';
        });
    });
  });

  /* ---------------- 顶栏：通知与帮助 ---------------- */
  const btnNotify = document.getElementById('btn-notify');
  const btnHelp = document.getElementById('btn-help');
  const helpModal = document.getElementById('help-modal');
  const helpClose = document.getElementById('help-close');

  function openHelp() {
    if (helpModal) helpModal.hidden = false;
  }

  function closeHelp() {
    if (helpModal) helpModal.hidden = true;
  }

  if (btnHelp) btnHelp.addEventListener('click', openHelp);
  if (helpClose) helpClose.addEventListener('click', closeHelp);

  if (helpModal) {
    helpModal.addEventListener('click', function (e) {
      if (e.target === helpModal) closeHelp();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !helpModal.hidden) closeHelp();
    });
  }

  // 铃铛：有待签收就跳到收件箱的待签收区并闪一下，没有就提示一句
  if (btnNotify) {
    btnNotify.addEventListener('click', function () {
      const pending = document.querySelectorAll('.btn-accept').length;
      if (!pending) {
        toast('暂时没有待签收的卡片', 'ok');
        return;
      }

      showPanel('panel-inbox');
      const block = document.querySelector('.incoming-block');
      if (!block) return;

      block.scrollIntoView({ block: 'center', behavior: 'smooth' });
      block.classList.remove('is-flash');
      void block.offsetWidth; // 强制回流，让动画能重播
      block.classList.add('is-flash');
      clearTimeout(block._flashTimer);
      block._flashTimer = setTimeout(function () { block.classList.remove('is-flash'); }, 1400);
    });
  }

  /* ---------------- 用户菜单 ---------------- */
  const userBtn = document.getElementById('user-btn');
  const userPopover = document.getElementById('user-popover');
  const logoutBtn = document.getElementById('btn-logout');

  function closePopover() {
    if (!userPopover || userPopover.hidden) return;
    userPopover.hidden = true;
    if (userBtn) userBtn.setAttribute('aria-expanded', 'false');
  }

  if (userBtn && userPopover) {
    userBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const willOpen = userPopover.hidden;
      userPopover.hidden = !willOpen;
      userBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', function (e) {
      if (userPopover.hidden) return;
      if (userPopover.contains(e.target)) return;
      closePopover();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closePopover();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      logoutBtn.disabled = true;
      logoutBtn.textContent = '正在退出…';
      fetch('/api/logout', { method: 'POST' })
        .then(function (res) { return res.json().catch(function () { return {}; }); })
        .then(function () { window.location.href = '/login'; })
        .catch(function () {
          logoutBtn.disabled = false;
          logoutBtn.textContent = '退出登录';
          window.alert('退出失败，请检查网络后重试');
        });
    });
  }

  /* ---------------- 头像菜单：我的圈子（切换 / 加入 / 新建 / 改名） ---------------- */
  const upBoards = document.getElementById('up-boards');
  const upJoin = document.getElementById('up-join');
  const upJoinCode = document.getElementById('up-join-code');
  const upCreate = document.getElementById('up-create');
  const upName = document.getElementById('up-name');
  const upRename = document.getElementById('up-rename');
  const upCopy = document.getElementById('up-copy');
  const upCode = document.getElementById('up-code');
  const upMembersBtn = document.getElementById('up-members-btn');
  const upMsg = document.getElementById('up-msg');

  function setUpMsg(text, type) {
    if (!upMsg) return;
    upMsg.textContent = text || '';
    upMsg.className = 'up-msg' + (type ? ' is-' + type : '');
  }

  function reloadSoon(delay) {
    setTimeout(function () { window.location.reload(); }, delay || 450);
  }

  // 点圈子名字就切过去，页面要重渲染，所以切完直接刷新
  if (upBoards) {
    upBoards.addEventListener('click', function (e) {
      const btn = e.target.closest('.up-board');
      if (!btn) return;
      if (btn.classList.contains('is-current')) {
        setUpMsg('已经在这个圈子里了');
        return;
      }
      setUpMsg('切换中…');
      apiFetch('/api/board/switch', {
        method: 'POST',
        body: { board_id: btn.dataset.boardId }
      })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) { setUpMsg(res.msg || '切换失败', 'error'); return; }
          setUpMsg(res.msg, 'ok');
          reloadSoon(350);
        })
        .catch(function () { setUpMsg('网络异常，切换失败', 'error'); });
    });
  }

  if (upJoin) {
    upJoin.addEventListener('submit', function (e) {
      e.preventDefault();
      const code = upJoinCode ? upJoinCode.value.trim() : '';
      if (!code) { setUpMsg('先填邀请码', 'error'); return; }
      setUpMsg('加入中…');
      apiFetch('/api/board/join', {
        method: 'POST',
        body: { invite_code: code }
      })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) { setUpMsg(res.msg || '加入失败', 'error'); return; }
          setUpMsg(res.msg, 'ok');
          reloadSoon(400);
        })
        .catch(function () { setUpMsg('网络异常，加入失败', 'error'); });
    });
  }

  if (upCreate) {
    upCreate.addEventListener('click', function () {
      const name = window.prompt('给新圈子起个名字', '我的新圈子');
      if (name === null) return;
      setUpMsg('创建中…');
      apiFetch('/api/board', { method: 'POST', body: { name: name } })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) { setUpMsg(res.msg || '创建失败', 'error'); return; }
          setUpMsg(res.msg, 'ok');
          reloadSoon(400);
        })
        .catch(function () { setUpMsg('网络异常，创建失败', 'error'); });
    });
  }

  if (upRename) {
    upRename.addEventListener('click', function () {
      const name = upName ? upName.value.trim() : '';
      if (!name) { setUpMsg('圈子名字不能为空', 'error'); return; }
      setUpMsg('保存中…');
      apiFetch('/api/board', { method: 'PATCH', body: { name: name } })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) { setUpMsg(res.msg || '改名失败', 'error'); return; }
          setUpMsg(res.msg, 'ok');
          reloadSoon(400);
        })
        .catch(function () { setUpMsg('网络异常，改名失败', 'error'); });
    });
  }

  if (upCopy) {
    upCopy.addEventListener('click', function () {
      const code = upCode ? upCode.textContent : '';
      if (!code) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code)
          .then(function () { setUpMsg('邀请码已复制', 'ok'); })
          .catch(function () { setUpMsg('复制失败，手动选中复制吧', 'error'); });
      } else {
        setUpMsg('当前浏览器不支持自动复制：' + code);
      }
    });
  }

  // 成员管理直接复用看板 ⋯ 的浮层，不另做一套
  if (upMembersBtn && boardMenuBtn && boardPopover) {
    upMembersBtn.addEventListener('click', function (e) {
      // 关键：不能让它冒泡到 document，否则"点外面就关"的监听会立刻把浮层关掉
      e.stopPropagation();
      if (userPopover) userPopover.hidden = true;
      if (userBtn) userBtn.setAttribute('aria-expanded', 'false');
      if (togglePopover(boardPopover, boardMenuBtn)) {
        setBpMsg('');
        loadBoard();
      }
    });
  }

  updateCounts();
})();
