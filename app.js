/* ============================================
   Smart Expense Tracker — Application Logic
   ============================================ */

(function () {
  'use strict';

  // ===== MODULE 1: Store (localStorage abstraction) =====
  const STORE_PREFIX = 'expTracker_';

  const Store = {
    _get(key) {
      try {
        return JSON.parse(localStorage.getItem(STORE_PREFIX + key));
      } catch {
        return null;
      }
    },

    _set(key, val) {
      localStorage.setItem(STORE_PREFIX + key, JSON.stringify(val));
    },

    getExpenses() {
      return this._get('expenses') || [];
    },

    saveExpenses(arr) {
      this._set('expenses', arr);
    },

    addExpense(exp) {
      const all = this.getExpenses();
      all.unshift(exp);
      this.saveExpenses(all);
    },

    deleteExpense(id) {
      this.saveExpenses(this.getExpenses().filter(e => e.id !== id));
    },

    updateExpense(id, updates) {
      const all = this.getExpenses();
      const idx = all.findIndex(e => e.id === id);
      if (idx !== -1) {
        all[idx] = { ...all[idx], ...updates };
        this.saveExpenses(all);
      }
    },

    getCorrections() {
      return this._get('categoryCorrections') || {};
    },

    saveCorrection(keyword, cat) {
      const c = this.getCorrections();
      c[keyword.toLowerCase()] = cat;
      this._set('categoryCorrections', c);
    },

    getWeeklyTarget() {
      return this._get('weeklyTarget') || 0;
    },

    setWeeklyTarget(val) {
      this._set('weeklyTarget', val);
    },

    getSettings() {
      return this._get('settings') || { currency: 'NGN', onboardingDone: false };
    },

    saveSettings(s) {
      this._set('settings', s);
    },

    exportAll() {
      return JSON.stringify({
        expenses: this.getExpenses(),
        categoryCorrections: this.getCorrections(),
        weeklyTarget: this.getWeeklyTarget(),
        settings: this.getSettings(),
        exportedAt: new Date().toISOString(),
        version: 1
      }, null, 2);
    },

    importAll(jsonString) {
      const data = JSON.parse(jsonString);
      if (!data.version || !Array.isArray(data.expenses)) {
        throw new Error('Invalid backup file format');
      }
      for (const exp of data.expenses) {
        if (!exp.id || typeof exp.amount !== 'number' || !exp.description) {
          throw new Error('Invalid expense data found in backup');
        }
      }
      this._set('expenses', data.expenses);
      this._set('categoryCorrections', data.categoryCorrections || {});
      this._set('weeklyTarget', data.weeklyTarget || 0);
      this._set('settings', data.settings || { currency: 'NGN', onboardingDone: false });
    },

    clearAll() {
      const keys = ['expenses', 'categoryCorrections', 'weeklyTarget', 'settings'];
      keys.forEach(k => localStorage.removeItem(STORE_PREFIX + k));
    }
  };

  // ===== MODULE 2: TextParser =====
  const TextParser = {
    MONTHS: {
      'jan': 0, 'january': 0, 'feb': 1, 'february': 1, 'mar': 2, 'march': 2,
      'apr': 3, 'april': 3, 'may': 4, 'jun': 5, 'june': 5,
      'jul': 6, 'july': 6, 'aug': 7, 'august': 7, 'sep': 8, 'september': 8,
      'oct': 9, 'october': 9, 'nov': 10, 'november': 10, 'dec': 11, 'december': 11
    },

    DAY_NAMES: {
      'sunday': 0, 'sun': 0,
      'monday': 1, 'mon': 1,
      'tuesday': 2, 'tue': 2, 'tues': 2,
      'wednesday': 3, 'wed': 3,
      'thursday': 4, 'thu': 4, 'thur': 4, 'thurs': 4,
      'friday': 5, 'fri': 5,
      'saturday': 6, 'sat': 6
    },

    parse(input) {
      let text = (input || '').trim();
      if (!text) return null;

      // 1. Extract date
      const dateResult = this._extractDate(text);
      text = dateResult.remaining;

      // 2. Extract amount
      const amountResult = this._extractAmount(text);
      if (!amountResult.amount) return null;
      text = amountResult.remaining;

      // 3. Clean description
      const description = text.trim().replace(/\s+/g, ' ');

      return {
        description: description || 'Expense',
        amount: amountResult.amount,
        date: dateResult.date || new Date()
      };
    },

    _extractAmount(text) {
      // Match amounts: 4500, 4,500, 3.2k, 150,000, 25000.50
      // Plain numbers first (\d+), then comma-separated (\d{1,3}(,\d{3})+)
      const regex = /(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([kK])?/g;
      let bestMatch = null;
      let bestAmount = 0;
      let match;

      while ((match = regex.exec(text)) !== null) {
        let numStr = match[1].replace(/,/g, '');
        let amount = parseFloat(numStr);
        if (match[2]) amount *= 1000;
        if (amount > bestAmount) {
          bestAmount = amount;
          bestMatch = match;
        }
      }

      if (!bestMatch) return { amount: null, remaining: text };

      const remaining = text.slice(0, bestMatch.index) + text.slice(bestMatch.index + bestMatch[0].length);
      return { amount: bestAmount, remaining };
    },

    _extractDate(text) {
      const lower = text.toLowerCase();
      const now = new Date();

      // Check "today"
      if (/\btoday\b/.test(lower)) {
        return { date: new Date(), remaining: text.replace(/\btoday\b/i, '') };
      }

      // Check "yesterday"
      if (/\byesterday\b/.test(lower)) {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        return { date: d, remaining: text.replace(/\byesterday\b/i, '') };
      }

      // Check day names (monday, tue, etc.)
      for (const [name, dayNum] of Object.entries(this.DAY_NAMES)) {
        const regex = new RegExp('\\b' + name + '\\b', 'i');
        if (regex.test(lower)) {
          const date = this._lastDayOfWeek(dayNum, now);
          return { date, remaining: text.replace(regex, '') };
        }
      }

      // Check "month day" patterns: "march 15", "mar 15th"
      for (const [name, monthNum] of Object.entries(this.MONTHS)) {
        const regex = new RegExp('\\b' + name + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b', 'i');
        const match = lower.match(regex);
        if (match) {
          const day = parseInt(match[1]);
          const date = new Date(now.getFullYear(), monthNum, day);
          if (date > now) date.setFullYear(date.getFullYear() - 1);
          return { date, remaining: text.replace(new RegExp(name + '\\s+\\d{1,2}(?:st|nd|rd|th)?', 'i'), '') };
        }
      }

      // Check bare ordinals: "15th", "1st" (assume current month)
      const ordinalMatch = lower.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/);
      if (ordinalMatch) {
        const day = parseInt(ordinalMatch[1]);
        if (day >= 1 && day <= 31) {
          const date = new Date(now.getFullYear(), now.getMonth(), day);
          if (date > now) date.setMonth(date.getMonth() - 1);
          return { date, remaining: text.replace(/\b\d{1,2}(?:st|nd|rd|th)\b/i, '') };
        }
      }

      return { date: null, remaining: text };
    },

    _lastDayOfWeek(targetDay, ref) {
      const d = new Date(ref);
      const current = d.getDay();
      let diff = current - targetDay;
      if (diff <= 0) diff += 7;
      d.setDate(d.getDate() - diff);
      d.setHours(ref.getHours(), ref.getMinutes(), 0, 0);
      return d;
    }
  };

  // ===== MODULE 3: CategoryEngine =====
  const CategoryEngine = {
    CATEGORIES: {
      'Food':          { emoji: '🍔', keywords: ['food', 'lunch', 'dinner', 'breakfast', 'shawarma', 'rice', 'suya', 'amala', 'jollof', 'chicken', 'burger', 'pizza', 'snack', 'meal', 'eat', 'restaurant', 'cafe', 'eatery', 'pepper soup', 'noodles', 'spaghetti', 'beans', 'pounded yam', 'eba', 'fufu'] },
      'Transport':     { emoji: '🚗', keywords: ['uber', 'bolt', 'taxi', 'bus', 'fuel', 'petrol', 'diesel', 'fare', 'transport', 'okada', 'keke', 'danfo', 'brt', 'ride', 'parking', 'toll'] },
      'Bills':         { emoji: '💡', keywords: ['electricity', 'nepa', 'light', 'water', 'bill', 'dstv', 'gotv', 'internet', 'wifi', 'cable', 'subscription', 'gas'] },
      'Entertainment': { emoji: '🎮', keywords: ['movie', 'cinema', 'netflix', 'spotify', 'game', 'club', 'party', 'event', 'show', 'concert', 'fun', 'hangout', 'outing'] },
      'Shopping':      { emoji: '🛍️', keywords: ['clothes', 'shoes', 'shirt', 'trouser', 'dress', 'bag', 'watch', 'phone', 'laptop', 'gadget', 'market', 'shop', 'mall', 'accessories'] },
      'Health':        { emoji: '💊', keywords: ['hospital', 'clinic', 'doctor', 'medicine', 'drug', 'pharmacy', 'health', 'gym', 'dental', 'medical', 'glasses', 'checkup'] },
      'Education':     { emoji: '📚', keywords: ['school', 'book', 'course', 'class', 'tuition', 'lesson', 'tutorial', 'exam', 'study', 'training', 'workshop'] },
      'Groceries':     { emoji: '🛒', keywords: ['groceries', 'provisions', 'tomato', 'pepper', 'onion', 'oil', 'garri', 'yam', 'vegetable', 'fruit', 'milk', 'bread', 'egg', 'sugar', 'salt', 'cereal'] },
      'Airtime':       { emoji: '📱', keywords: ['airtime', 'recharge', 'data', 'mtn', 'glo', 'airtel', '9mobile', 'credit', 'topup'] },
      'Transfer':      { emoji: '💸', keywords: ['transfer', 'send', 'sent', 'gave', 'gift', 'dash', 'lend', 'borrow', 'owe', 'tithe', 'offering', 'donation'] },
      'Rent':          { emoji: '🏠', keywords: ['rent', 'house', 'apartment', 'flat', 'accommodation', 'lodge', 'hostel', 'lease'] },
      'Other':         { emoji: '📦', keywords: [] }
    },

    infer(description) {
      const words = description.toLowerCase().split(/\s+/).filter(w => w.length > 0);
      const corrections = Store.getCorrections();

      // 1. Check full description in corrections
      const fullDesc = description.toLowerCase();
      if (corrections[fullDesc]) {
        const cat = corrections[fullDesc];
        const catData = this.CATEGORIES[cat] || this.CATEGORIES['Other'];
        return { category: cat, emoji: catData.emoji, confidence: 1.0 };
      }

      // 2. Check individual words in corrections
      for (const word of words) {
        if (corrections[word]) {
          const cat = corrections[word];
          const catData = this.CATEGORIES[cat] || this.CATEGORIES['Other'];
          return { category: cat, emoji: catData.emoji, confidence: 1.0 };
        }
      }

      // 3. Keyword matching with scoring
      let bestCat = 'Other';
      let bestScore = 0;

      for (const [category, { keywords }] of Object.entries(this.CATEGORIES)) {
        if (category === 'Other') continue;
        let score = 0;
        for (const word of words) {
          if (keywords.includes(word)) {
            score += 2;
          } else {
            for (const kw of keywords) {
              if (word.length >= 3 && (word.startsWith(kw) || kw.startsWith(word))) {
                score += 0.8;
                break;
              }
            }
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestCat = category;
        }
      }

      const confidence = bestScore > 0 ? Math.min(bestScore / 3, 1.0) : 0;
      return {
        category: bestCat,
        emoji: this.CATEGORIES[bestCat].emoji,
        confidence
      };
    },

    learn(description, category) {
      const words = description.toLowerCase().split(/\s+/).filter(w => w.length > 2);
      const meaningful = words.sort((a, b) => b.length - a.length)[0];
      if (meaningful) Store.saveCorrection(meaningful, category);
      Store.saveCorrection(description.toLowerCase(), category);
    },

    getAllCategories() {
      return Object.entries(this.CATEGORIES).map(([name, { emoji }]) => ({ name, emoji }));
    }
  };

  // ===== MODULE 4: InsightsEngine =====
  const InsightsEngine = {
    compute(expenses) {
      const now = new Date();
      const today = this._startOfDay(now);
      const weekStart = this._startOfWeek(now);
      const lastWeekStart = new Date(weekStart);
      lastWeekStart.setDate(lastWeekStart.getDate() - 7);

      // Today's total
      const todayTotal = expenses
        .filter(e => new Date(e.date) >= today)
        .reduce((sum, e) => sum + e.amount, 0);

      // This week's total
      const weekTotal = expenses
        .filter(e => new Date(e.date) >= weekStart)
        .reduce((sum, e) => sum + e.amount, 0);

      // Last week's total (same period for fair comparison)
      const dayOfWeek = now.getDay() === 0 ? 7 : now.getDay();
      const lastWeekSamePeriodEnd = new Date(lastWeekStart);
      lastWeekSamePeriodEnd.setDate(lastWeekSamePeriodEnd.getDate() + dayOfWeek);
      const lastWeekTotal = expenses
        .filter(e => {
          const d = new Date(e.date);
          return d >= lastWeekStart && d < lastWeekSamePeriodEnd;
        })
        .reduce((sum, e) => sum + e.amount, 0);

      // Week change percentage
      let weekChange = null;
      if (lastWeekTotal > 0) {
        weekChange = Math.round(((weekTotal - lastWeekTotal) / lastWeekTotal) * 100);
      }

      // Top category this week
      const catTotals = {};
      expenses
        .filter(e => new Date(e.date) >= weekStart)
        .forEach(e => {
          catTotals[e.category] = (catTotals[e.category] || 0) + e.amount;
        });
      const topEntry = Object.entries(catTotals).sort((a, b) => b[1] - a[1])[0] || null;
      const topCategory = topEntry ? { name: topEntry[0], amount: topEntry[1] } : null;

      // Days since last log
      let daysSinceLog = null;
      if (expenses.length > 0) {
        const sorted = [...expenses].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const lastLogDate = new Date(sorted[0].createdAt);
        daysSinceLog = Math.floor((now - lastLogDate) / 86400000);
      }

      // Weekly target
      const weeklyTarget = Store.getWeeklyTarget();

      return {
        todayTotal,
        weekTotal,
        lastWeekTotal,
        weekChange,
        topCategory,
        daysSinceLog,
        weeklyTarget,
        weeklyProgress: weeklyTarget > 0 ? Math.min((weekTotal / weeklyTarget) * 100, 100) : 0
      };
    },

    _startOfDay(d) {
      const s = new Date(d);
      s.setHours(0, 0, 0, 0);
      return s;
    },

    _startOfWeek(d) {
      const s = new Date(d);
      s.setHours(0, 0, 0, 0);
      const day = s.getDay();
      const diff = (day === 0 ? -6 : 1) - day; // Monday = start
      s.setDate(s.getDate() + diff);
      return s;
    }
  };

  // ===== MODULE 5: Formatters =====
  function formatNaira(amount) {
    return '₦' + amount.toLocaleString('en-NG');
  }

  function formatTime(dateStr) {
    const d = new Date(dateStr);
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  }

  function formatDateLabel(dateStr) {
    const d = new Date(dateStr);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const expDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());

    if (expDay.getTime() === today.getTime()) return 'Today';
    if (expDay.getTime() === yesterday.getTime()) return 'Yesterday';
    if (expDay >= weekAgo) return d.toLocaleDateString('en-US', { weekday: 'long' });
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function getCategoryPillClass(category) {
    const map = {
      'Food': 'cat-pill-food', 'Transport': 'cat-pill-transport', 'Bills': 'cat-pill-bills',
      'Entertainment': 'cat-pill-entertainment', 'Shopping': 'cat-pill-shopping', 'Health': 'cat-pill-health',
      'Education': 'cat-pill-education', 'Groceries': 'cat-pill-groceries', 'Airtime': 'cat-pill-airtime',
      'Transfer': 'cat-pill-transfer', 'Rent': 'cat-pill-rent', 'Other': 'cat-pill-other'
    };
    return map[category] || 'cat-pill-other';
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  // ===== MODULE 6: UI Controller =====
  const UI = {
    // State
    pendingParse: null,
    undoTimer: null,
    undoExpense: null,
    expandedRowId: null,
    categorySelectorOpen: false,
    searchQuery: '',

    // DOM refs
    els: {},

    init() {
      this.cacheElements();
      this.bindEvents();
      this.render();
      this.loadSettings();
    },

    cacheElements() {
      this.els = {
        viewHome: document.getElementById('view-home'),
        viewSettings: document.getElementById('view-settings'),
        input: document.getElementById('expense-input'),
        btnAdd: document.getElementById('btn-add'),
        btnClearInput: document.getElementById('btn-clear-input'),
        parsePreview: document.getElementById('parse-preview'),
        previewText: document.getElementById('preview-text'),
        quickChips: document.getElementById('quick-chips'),
        searchBar: document.getElementById('search-bar'),
        searchInput: document.getElementById('search-input'),
        insightsSection: document.getElementById('insights-section'),
        insightToday: document.getElementById('insight-today'),
        insightWeek: document.getElementById('insight-week'),
        insightWeekChange: document.getElementById('insight-week-change'),
        insightTopCat: document.getElementById('insight-top-cat'),
        insightBudget: document.getElementById('insight-budget'),
        budgetCard: document.getElementById('budget-card'),
        insightProgressWrap: document.getElementById('insight-progress-wrap'),
        insightProgressBar: document.getElementById('insight-progress-bar'),
        insightNudge: document.getElementById('insight-nudge'),
        transactionsSection: document.getElementById('transactions-section'),
        emptyState: document.getElementById('empty-state'),
        listSpacer: document.getElementById('list-spacer'),
        tabBar: document.getElementById('tab-bar'),
        undoToast: document.getElementById('undo-toast'),
        undoBtn: document.getElementById('undo-btn'),
        undoTimerEl: document.getElementById('undo-timer'),
        inputWeeklyTarget: document.getElementById('input-weekly-target'),
        btnSaveTarget: document.getElementById('btn-save-target'),
        btnExportCsvSettings: document.getElementById('btn-export-csv-settings'),
        btnBackup: document.getElementById('btn-backup'),
        btnRestore: document.getElementById('btn-restore'),
        fileRestore: document.getElementById('file-restore'),
        btnClearData: document.getElementById('btn-clear-data'),
        confirmModal: document.getElementById('confirm-modal'),
        modalOverlay: document.getElementById('modal-overlay'),
        modalTitle: document.getElementById('modal-title'),
        modalMessage: document.getElementById('modal-message'),
        modalCancel: document.getElementById('modal-cancel'),
        modalConfirm: document.getElementById('modal-confirm'),
      };
    },

    bindEvents() {
      // Input
      this.els.input.addEventListener('input', () => this.onInputChange());
      this.els.input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.onEnter();
      });
      this.els.btnAdd.addEventListener('click', () => this.confirmExpense());
      this.els.btnClearInput.addEventListener('click', () => {
        this.els.input.value = '';
        this.onInputChange();
        this.els.input.focus();
      });

      // Search
      this.els.searchInput.addEventListener('input', () => {
        this.searchQuery = this.els.searchInput.value.trim().toLowerCase();
        this.render();
      });

      // Navigation
      this.els.tabBar.querySelectorAll('button[data-view]').forEach(btn => {
        btn.addEventListener('click', () => this.switchView(btn.dataset.view));
      });

      // Undo
      this.els.undoBtn.addEventListener('click', () => this.undoDelete());

      // Budget card → navigate to Settings
      this.els.budgetCard.addEventListener('click', () => {
        this.switchView('settings');
        setTimeout(() => {
          this.els.inputWeeklyTarget.focus();
          this.els.inputWeeklyTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      });

      // Settings
      this.els.btnSaveTarget.addEventListener('click', () => this.saveWeeklyTarget());
      this.els.btnExportCsvSettings.addEventListener('click', () => this.exportCSV());
      this.els.btnBackup.addEventListener('click', () => this.backupData());
      this.els.btnRestore.addEventListener('click', () => this.els.fileRestore.click());
      this.els.fileRestore.addEventListener('change', (e) => this.restoreData(e));
      this.els.btnClearData.addEventListener('click', () => this.clearData());

      // Modal
      this.els.modalCancel.addEventListener('click', () => this.hideModal());
      this.els.modalOverlay.addEventListener('click', () => this.hideModal());

      // Close category selector on outside click
      document.addEventListener('click', (e) => {
        if (this.categorySelectorOpen && !e.target.closest('.category-selector') && !e.target.closest('.category-pill')) {
          this.closeCategorySelector();
        }
      });
    },

    // --- Input Handling ---
    onInputChange() {
      const val = this.els.input.value.trim();

      // Show/hide clear button
      this.els.btnClearInput.classList.toggle('hidden', !val);

      if (!val) {
        this.hideParsePeview();
        this.pendingParse = null;
        this.els.btnAdd.classList.add('opacity-0', 'pointer-events-none');
        return;
      }

      const parsed = TextParser.parse(val);
      if (parsed) {
        const inferred = CategoryEngine.infer(parsed.description);
        this.pendingParse = { ...parsed, ...inferred };
        this.showParsePreview(this.pendingParse);
        this.els.btnAdd.classList.remove('opacity-0', 'pointer-events-none');
      } else {
        this.hideParsePeview();
        this.pendingParse = null;
        this.els.btnAdd.classList.add('opacity-0', 'pointer-events-none');
      }
    },

    showParsePreview(data) {
      const dateLabel = formatDateLabel(data.date);
      this.els.previewText.innerHTML = `
        <span class="inline-flex items-center gap-1">
          <span>${data.emoji}</span>
          <span class="font-medium text-txt">${this._capitalize(data.description)}</span>
          <span class="text-txt-tertiary">·</span>
          <span class="text-accent font-semibold">${formatNaira(data.amount)}</span>
          <span class="text-txt-tertiary">·</span>
          <span class="text-txt-tertiary">${dateLabel}</span>
        </span>
      `;
      this.els.parsePreview.classList.remove('hidden-preview');
      this.els.parsePreview.classList.add('visible');
    },

    hideParsePeview() {
      this.els.parsePreview.classList.add('hidden-preview');
      this.els.parsePreview.classList.remove('visible');
    },

    onEnter() {
      if (this.pendingParse) {
        this.confirmExpense();
      }
    },

    confirmExpense() {
      if (!this.pendingParse) return;

      const expense = {
        id: generateId(),
        description: this._capitalize(this.pendingParse.description),
        amount: this.pendingParse.amount,
        category: this.pendingParse.category,
        categoryEmoji: this.pendingParse.emoji,
        date: this.pendingParse.date.toISOString(),
        notes: '',
        createdAt: new Date().toISOString()
      };

      Store.addExpense(expense);
      this.pendingParse = null;
      this.els.input.value = '';
      this.els.btnClearInput.classList.add('hidden');
      this.hideParsePeview();
      this.els.btnAdd.classList.add('opacity-0', 'pointer-events-none');
      this.render();
      this.els.input.focus();

      // Haptic feedback on mobile
      if (navigator.vibrate) navigator.vibrate(10);
    },

    // --- Rendering ---
    render() {
      const expenses = Store.getExpenses();

      // Filter by search query
      let filtered = expenses;
      if (this.searchQuery) {
        filtered = expenses.filter(e =>
          e.description.toLowerCase().includes(this.searchQuery) ||
          e.category.toLowerCase().includes(this.searchQuery) ||
          formatNaira(e.amount).toLowerCase().includes(this.searchQuery)
        );
      }

      this.renderTransactions(filtered);
      this.renderInsights(expenses); // Insights always use full data
      this.renderEmptyState(expenses.length === 0);
      this.renderQuickChips(expenses);

      // Show/hide search bar
      this.els.searchBar.classList.toggle('hidden', expenses.length < 4);
      this.els.listSpacer.classList.toggle('hidden', expenses.length === 0);
    },

    renderTransactions(expenses) {
      const container = this.els.transactionsSection;
      container.innerHTML = '';

      if (expenses.length === 0) return;

      // Group by date
      const groups = {};
      const groupOrder = [];

      for (const exp of expenses) {
        const label = formatDateLabel(exp.date);
        if (!groups[label]) {
          groups[label] = [];
          groupOrder.push(label);
        }
        groups[label].push(exp);
      }

      for (const label of groupOrder) {
        const groupEl = document.createElement('div');
        groupEl.className = 'space-y-2';

        // Date header
        const header = document.createElement('h3');
        header.className = 'text-[12px] font-semibold text-txt-tertiary uppercase tracking-wider px-1 mb-1';
        header.textContent = label;
        groupEl.appendChild(header);

        // Transaction rows
        for (const exp of groups[label]) {
          groupEl.appendChild(this.createTransactionRow(exp));
        }

        container.appendChild(groupEl);
      }
    },

    createTransactionRow(exp) {
      const row = document.createElement('div');
      row.className = 'transaction-row glass-card-sm shadow-card p-4 spring-in-fast';
      row.dataset.id = exp.id;

      const isExpanded = this.expandedRowId === exp.id;

      row.innerHTML = `
        <div class="flex items-center gap-3">
          <span class="text-xl flex-shrink-0">${exp.categoryEmoji}</span>
          <div class="flex-1 min-w-0">
            <p class="text-[14px] font-medium truncate-text">${exp.description}</p>
            <div class="flex items-center gap-2 mt-0.5">
              <span class="category-pill ${getCategoryPillClass(exp.category)}" data-expense-id="${exp.id}">${exp.categoryEmoji} ${exp.category}</span>
              <span class="text-[11px] text-txt-tertiary">${formatTime(exp.date)}</span>
            </div>
          </div>
          <p class="text-[15px] font-semibold tracking-[-0.01em] flex-shrink-0">${formatNaira(exp.amount)}</p>
        </div>
        ${isExpanded ? this._expandedContent(exp) : ''}
      `;

      // Tap to expand/collapse
      row.addEventListener('click', (e) => {
        if (e.target.closest('.category-pill') || e.target.closest('.category-selector') ||
            e.target.closest('.btn-delete-row') || e.target.closest('.btn-edit-amount') ||
            e.target.closest('.notes-input')) return;
        this.toggleExpand(exp.id);
      });

      // Category pill click
      const pill = row.querySelector('.category-pill');
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openCategorySelector(exp.id, pill);
      });

      return row;
    },

    _expandedContent(exp) {
      return `
        <div class="expand-enter mt-3 pt-3 border-t border-glass-border">
          <div class="flex items-center gap-2 mb-3">
            <input
              type="text"
              class="notes-input flex-1 bg-transparent border border-glass-border rounded-lg px-3 py-2 text-[13px] text-txt-secondary placeholder:text-txt-tertiary focus:border-accent focus:outline-none transition-colors"
              placeholder="Add a note..."
              value="${exp.notes || ''}"
              data-expense-id="${exp.id}"
            >
          </div>
          <div class="flex items-center gap-2">
            <button class="btn-edit-amount btn-ghost text-[12px] py-1.5 px-3 flex items-center gap-1.5" data-expense-id="${exp.id}">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
              </svg>
              Edit Amount
            </button>
            <button class="btn-delete-row btn-danger text-[12px] py-1.5 px-3 flex items-center gap-1.5" data-expense-id="${exp.id}">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
              </svg>
              Delete
            </button>
          </div>
        </div>
      `;
    },

    toggleExpand(id) {
      this.expandedRowId = this.expandedRowId === id ? null : id;
      this.render();

      // Bind events for expanded content
      if (this.expandedRowId) {
        const notesInput = document.querySelector(`.notes-input[data-expense-id="${id}"]`);
        if (notesInput) {
          notesInput.addEventListener('blur', () => {
            Store.updateExpense(id, { notes: notesInput.value });
          });
          notesInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') notesInput.blur();
          });
        }

        const editBtn = document.querySelector(`.btn-edit-amount[data-expense-id="${id}"]`);
        if (editBtn) {
          editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.editAmount(id);
          });
        }

        const deleteBtn = document.querySelector(`.btn-delete-row[data-expense-id="${id}"]`);
        if (deleteBtn) {
          deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.deleteWithUndo(id);
          });
        }
      }
    },

    editAmount(id) {
      const expense = Store.getExpenses().find(e => e.id === id);
      if (!expense) return;
      const newAmount = prompt('Enter new amount (₦):', expense.amount);
      if (newAmount !== null) {
        const parsed = parseFloat(newAmount.replace(/[,₦\s]/g, ''));
        if (!isNaN(parsed) && parsed > 0) {
          Store.updateExpense(id, { amount: parsed });
          this.render();
        }
      }
    },

    // --- Category Selector ---
    openCategorySelector(expenseId, pillEl) {
      this.closeCategorySelector();
      this.categorySelectorOpen = true;

      const categories = CategoryEngine.getAllCategories();
      const expense = Store.getExpenses().find(e => e.id === expenseId);

      const selector = document.createElement('div');
      selector.className = 'category-selector shadow-floating spring-in-fast';
      selector.style.minWidth = '180px';

      categories.forEach(({ name, emoji }) => {
        const opt = document.createElement('div');
        opt.className = `category-option ${name === expense.category ? 'selected' : ''}`;
        opt.innerHTML = `<span>${emoji}</span><span>${name}</span>`;
        opt.addEventListener('click', (e) => {
          e.stopPropagation();
          Store.updateExpense(expenseId, { category: name, categoryEmoji: emoji });
          CategoryEngine.learn(expense.description, name);
          this.closeCategorySelector();
          this.render();
        });
        selector.appendChild(opt);
      });

      // Position fixed on body so it floats above all transaction rows
      document.body.appendChild(selector);
      selector.style.position = 'fixed';
      selector.style.zIndex = '9999';

      const rect = pillEl.getBoundingClientRect();
      selector.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 200)) + 'px';

      // Open downward by default; upward if not enough space below (260px for dropdown + tab bar)
      const tabBarHeight = 80;
      const spaceBelow = window.innerHeight - rect.bottom - tabBarHeight;
      if (spaceBelow < 260) {
        // Open upward — also clamp so it doesn't go above viewport
        const bottomPos = window.innerHeight - rect.top + 4;
        selector.style.bottom = bottomPos + 'px';
        selector.style.top = 'auto';
        selector.style.maxHeight = Math.min(240, window.innerHeight - bottomPos - 8) + 'px';
      } else {
        selector.style.top = (rect.bottom + 4) + 'px';
        selector.style.bottom = 'auto';
      }
    },

    closeCategorySelector() {
      document.querySelectorAll('.category-selector').forEach(el => el.remove());
      this.categorySelectorOpen = false;
    },

    // --- Delete with Undo ---
    deleteWithUndo(id) {
      const expense = Store.getExpenses().find(e => e.id === id);
      if (!expense) return;

      this.undoExpense = expense;
      Store.deleteExpense(id);
      this.expandedRowId = null;
      this.render();

      // Show toast
      this.showUndoToast();
    },

    showUndoToast() {
      if (this.undoTimer) {
        clearInterval(this.undoTimer);
      }

      let seconds = 5;
      this.els.undoToast.classList.remove('hidden');
      this.els.undoToast.classList.add('toast-slide');
      this.els.undoTimerEl.textContent = seconds + 's';

      this.undoTimer = setInterval(() => {
        seconds--;
        this.els.undoTimerEl.textContent = seconds + 's';
        if (seconds <= 0) {
          this.hideUndoToast();
          this.undoExpense = null;
        }
      }, 1000);
    },

    hideUndoToast() {
      if (this.undoTimer) {
        clearInterval(this.undoTimer);
        this.undoTimer = null;
      }
      this.els.undoToast.classList.add('toast-exit');
      setTimeout(() => {
        this.els.undoToast.classList.remove('toast-slide', 'toast-exit');
        this.els.undoToast.classList.add('hidden');
      }, 250);
    },

    undoDelete() {
      if (!this.undoExpense) return;
      Store.addExpense(this.undoExpense);
      this.undoExpense = null;
      this.hideUndoToast();
      this.render();
    },

    // --- Insights ---
    renderInsights(expenses) {
      const data = InsightsEngine.compute(expenses);

      this.els.insightToday.textContent = formatNaira(data.todayTotal);
      this.els.insightWeek.textContent = formatNaira(data.weekTotal);

      // Week change
      if (data.weekChange !== null) {
        const isUp = data.weekChange >= 0;
        this.els.insightWeekChange.textContent = `${isUp ? '↑' : '↓'} ${Math.abs(data.weekChange)}% vs last week`;
        this.els.insightWeekChange.className = `text-[11px] font-medium mt-0.5 ${isUp ? 'text-danger' : 'text-success'}`;
        this.els.insightWeekChange.classList.remove('hidden');
      } else {
        this.els.insightWeekChange.classList.add('hidden');
      }

      // Top category
      if (data.topCategory) {
        const catData = CategoryEngine.CATEGORIES[data.topCategory.name];
        this.els.insightTopCat.innerHTML = `${catData ? catData.emoji : ''} ${data.topCategory.name}<br><span class="text-[11px] text-txt-tertiary font-normal">${formatNaira(data.topCategory.amount)}</span>`;
      } else {
        this.els.insightTopCat.textContent = '—';
      }

      // Budget / weekly target
      if (data.weeklyTarget > 0) {
        const remaining = data.weeklyTarget - data.weekTotal;
        const isOver = remaining < 0;
        if (isOver) {
          this.els.insightBudget.innerHTML = `<span class="text-danger">${formatNaira(Math.abs(remaining))}</span><br><span class="text-[11px] text-txt-tertiary font-normal">over ${formatNaira(data.weeklyTarget)} weekly</span>`;
        } else {
          this.els.insightBudget.innerHTML = `${formatNaira(remaining)}<br><span class="text-[11px] text-txt-tertiary font-normal">left of ${formatNaira(data.weeklyTarget)} weekly</span>`;
        }
        this.els.insightProgressWrap.classList.remove('hidden');
        this.els.insightProgressBar.style.width = Math.min(data.weeklyProgress, 100) + '%';
        this.els.insightProgressBar.classList.toggle('over-budget', isOver);
      } else {
        this.els.insightBudget.innerHTML = '<span class="text-txt-tertiary text-[12px]">Tap to set</span>';
        this.els.insightProgressWrap.classList.add('hidden');
      }

      // Nudge
      if (data.daysSinceLog !== null && data.daysSinceLog >= 2) {
        this.els.insightNudge.textContent = `⏰ You haven't logged in ${data.daysSinceLog} days. Don't forget to track!`;
        this.els.insightNudge.classList.remove('hidden');
      } else {
        this.els.insightNudge.classList.add('hidden');
      }
    },

    // --- Empty State ---
    renderEmptyState(isEmpty) {
      this.els.emptyState.classList.toggle('hidden', !isEmpty);
      this.els.insightsSection.classList.toggle('hidden', isEmpty);
    },

    // --- Quick-Add Chips ---
    renderQuickChips(expenses) {
      const container = this.els.quickChips;
      container.innerHTML = '';

      if (expenses.length === 0) {
        // Show example chips for new users
        const examples = [
          { text: 'lunch 2500', emoji: '🍔' },
          { text: 'uber 1.5k', emoji: '🚗' },
          { text: 'airtime 500', emoji: '📱' },
        ];
        examples.forEach(({ text, emoji }) => {
          const chip = document.createElement('button');
          chip.className = 'quick-chip';
          chip.innerHTML = `<span>${emoji}</span><span>${text}</span>`;
          chip.addEventListener('click', () => {
            this.els.input.value = text;
            this.onInputChange();
            this.els.input.focus();
          });
          container.appendChild(chip);
        });
        return;
      }

      // Build frequency map of descriptions
      const freq = {};
      expenses.forEach(e => {
        const key = e.description.toLowerCase();
        freq[key] = (freq[key] || { count: 0, desc: e.description, emoji: e.categoryEmoji, amount: e.amount });
        freq[key].count++;
      });

      // Top 3 most frequent
      const top = Object.values(freq)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);

      if (top.length === 0) return;

      top.forEach(({ desc, emoji, amount }) => {
        const chip = document.createElement('button');
        chip.className = 'quick-chip';
        chip.innerHTML = `<span>${emoji}</span><span>${desc} ${formatNaira(amount)}</span>`;
        chip.addEventListener('click', () => {
          this.els.input.value = `${desc.toLowerCase()} ${amount}`;
          this.onInputChange();
          this.els.input.focus();
        });
        container.appendChild(chip);
      });
    },

    // --- Navigation ---
    switchView(view) {
      const views = { home: this.els.viewHome, settings: this.els.viewSettings };

      Object.values(views).forEach(v => v.classList.add('hidden'));
      views[view].classList.remove('hidden');

      this.els.tabBar.querySelectorAll('button[data-view]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === view);
      });

      if (view === 'settings') {
        this.loadSettings();
      }
    },

    // --- Settings ---
    loadSettings() {
      const target = Store.getWeeklyTarget();
      if (target > 0) {
        this.els.inputWeeklyTarget.value = target;
      }
    },

    saveWeeklyTarget() {
      const val = parseFloat(this.els.inputWeeklyTarget.value);
      if (!isNaN(val) && val >= 0) {
        Store.setWeeklyTarget(val);
        this.render();
        this.showToastMessage('Weekly target saved!');
      }
    },

    // --- Export CSV ---
    exportCSV() {
      const expenses = Store.getExpenses();
      if (expenses.length === 0) {
        this.showToastMessage('No expenses to export');
        return;
      }

      const headers = ['Date', 'Description', 'Amount (₦)', 'Category', 'Notes'];
      const rows = expenses.map(e => {
        const d = new Date(e.date);
        const dateStr = d.toLocaleDateString('en-GB');
        return [
          dateStr,
          `"${e.description.replace(/"/g, '""')}"`,
          e.amount,
          e.category,
          `"${(e.notes || '').replace(/"/g, '""')}"`
        ].join(',');
      });

      const csv = [headers.join(','), ...rows].join('\n');
      const now = new Date();
      const filename = `expenses_${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.csv`;
      this._downloadFile(csv, filename, 'text/csv');
    },

    // --- Backup ---
    backupData() {
      const json = Store.exportAll();
      const now = new Date();
      const filename = `expense_backup_${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`;
      this._downloadFile(json, filename, 'application/json');
      this.showToastMessage('Backup downloaded!');
    },

    // --- Restore ---
    restoreData(e) {
      const file = e.target.files[0];
      if (!file) return;

      this.showModal(
        'Restore Data',
        'This will replace all current data with the backup. This cannot be undone. Continue?',
        () => {
          const reader = new FileReader();
          reader.onload = (ev) => {
            try {
              Store.importAll(ev.target.result);
              this.render();
              this.loadSettings();
              this.showToastMessage('Data restored successfully!');
            } catch (err) {
              this.showToastMessage('Error: ' + err.message);
            }
          };
          reader.readAsText(file);
        }
      );

      // Reset file input
      e.target.value = '';
    },

    // --- Clear Data ---
    clearData() {
      this.showModal(
        'Clear All Data',
        'This will permanently delete all your expenses, categories, and settings. This cannot be undone.',
        () => {
          Store.clearAll();
          this.expandedRowId = null;
          this.render();
          this.loadSettings();
          this.els.inputWeeklyTarget.value = '';
          this.showToastMessage('All data cleared');
        }
      );
    },

    // --- Modal ---
    showModal(title, message, onConfirm) {
      this.els.modalTitle.textContent = title;
      this.els.modalMessage.textContent = message;
      this.els.confirmModal.classList.remove('hidden');

      const handler = () => {
        onConfirm();
        this.hideModal();
        this.els.modalConfirm.removeEventListener('click', handler);
      };
      this.els.modalConfirm.addEventListener('click', handler);
    },

    hideModal() {
      this.els.confirmModal.classList.add('hidden');
    },

    // --- Toast Messages ---
    showToastMessage(msg) {
      // Reuse undo toast briefly for simple messages
      if (this.undoTimer) clearInterval(this.undoTimer);
      this.els.undoToast.innerHTML = `<span class="text-sm font-medium">${msg}</span>`;
      this.els.undoToast.classList.remove('hidden');
      this.els.undoToast.classList.add('toast-slide');

      setTimeout(() => {
        this.els.undoToast.classList.add('toast-exit');
        setTimeout(() => {
          this.els.undoToast.classList.remove('toast-slide', 'toast-exit');
          this.els.undoToast.classList.add('hidden');
          // Restore undo toast content
          this.els.undoToast.innerHTML = `
            <span>Expense deleted</span>
            <button id="undo-btn" class="text-accent font-semibold hover:text-accent-hover transition-opacity duration-200">Undo</button>
            <span id="undo-timer" class="text-txt-tertiary text-[12px] tabular-nums">5s</span>
          `;
          this.els.undoBtn = document.getElementById('undo-btn');
          this.els.undoTimerEl = document.getElementById('undo-timer');
          this.els.undoBtn.addEventListener('click', () => this.undoDelete());
        }, 250);
      }, 2000);
    },

    // --- Helpers ---
    _capitalize(str) {
      if (!str) return str;
      return str.charAt(0).toUpperCase() + str.slice(1);
    },

    _downloadFile(content, filename, mimeType) {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  // ===== MODULE 6: Install Prompt =====
  const InstallPrompt = {
    _deferredPrompt: null,

    init() {
      const banner = document.getElementById('install-banner');
      const btnInstall = document.getElementById('btn-install');
      const btnDismiss = document.getElementById('btn-dismiss-install');

      if (!banner || !btnInstall) return;

      // Check if already dismissed recently (24 hours)
      const dismissed = Store._get('installDismissed');
      if (dismissed && Date.now() - dismissed < 86400000) return;

      // Check if already installed (standalone mode)
      if (window.matchMedia('(display-mode: standalone)').matches) return;

      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        this._deferredPrompt = e;
        banner.classList.remove('hidden');
        banner.style.animation = 'springIn 0.5s cubic-bezier(0.34,1.56,0.64,1) forwards';
      });

      btnInstall.addEventListener('click', async () => {
        if (!this._deferredPrompt) return;
        this._deferredPrompt.prompt();
        const { outcome } = await this._deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          banner.classList.add('hidden');
        }
        this._deferredPrompt = null;
      });

      btnDismiss.addEventListener('click', () => {
        banner.style.animation = 'toastExit 0.3s ease forwards';
        setTimeout(() => banner.classList.add('hidden'), 300);
        Store._set('installDismissed', Date.now());
      });

      // Hide banner if app gets installed
      window.addEventListener('appinstalled', () => {
        banner.classList.add('hidden');
        this._deferredPrompt = null;
      });
    }
  };

  // ===== Initialize =====
  document.addEventListener('DOMContentLoaded', () => {
    UI.init();
    InstallPrompt.init();
  });

})();
