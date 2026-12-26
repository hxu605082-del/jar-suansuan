/* Jar i18n：渲染后翻译。
   简中原文保留在模板里；繁中做字级转换，英文走词表 + 句式规则。
   动态拼接的句子（本期第 N 天…）用正则规则处理，避免逐条改模板。 */
(function (global) {
  const LANGS = [
    { id: 'zh-Hans', label: '简' },
    { id: 'zh-Hant', label: '繁' },
    { id: 'en', label: 'EN' },
  ];

  const EN = {
    // 导航
    '今日': 'Today', '流水': 'History', '设置': 'Settings', '语言': 'Language',
    '文字大小': 'Text size', '标准': 'Standard', '大': 'Large', '特大': 'Extra large',
    '预算与信封': 'Budget & envelopes', '外观与语言': 'Appearance & language',
    '货币与汇率': 'Currency & rates', '同步与数据': 'Sync & data',
    '返回设置': 'Back to Settings', '版本': 'Version', '未登录': 'Not signed in',
    '个信封': 'envelopes', '数据': 'Data',
    '庆祝': 'Celebration', '彩带与音效': 'Confetti & sound',
    '开': 'On', '关': 'Off', '已开启': 'On', '已关闭': 'Off',
    // 首页
    '今天还能花': 'Left today',
    '信封': 'Envelopes',
    '本期走势': 'Trend',
    '最近': 'Recent',
    '每日花费': 'Daily spend',
    '钱花在哪': 'Where it goes',
    '记一笔': 'Add',
    '＋ 记一笔': '＋ Add',
    '存款': 'Savings', '吃饭': 'Food', '买菜日用': 'Groceries', '交通订阅': 'Transport',
    '已划走': 'Set aside', '待划走': 'To set aside', '固定': 'Fixed',
    '超支': 'Over', '剩': 'Left',
    '不计入消费': 'not spending',
    '本期生活费到账了吗？': 'Allowance arrived?',
    '确认': 'Confirm',
    '去更新': 'Update', '核对': 'Check',
    '还没有记录。点下面的按钮记第一笔。': 'No entries yet. Tap the button to add one.',
    '还没有记录': 'No entries yet',
    '还没有记录。': 'No entries yet.',
    '记下第一笔，这里会出现走势和占比。': 'Add your first entry and the trend shows up here.',
    '一天 2–3 笔就够，不用追求全记。': '2–3 a day is plenty — no need to log everything.',
    '我连不了外网查实时汇率。手机上看一眼，改这两个数就行；没变就点下面。':
      'No internet here for live rates. Check on your phone, adjust these two numbers, or just confirm below.',
    '1 人民币 =': '1 CNY =', '1 美元 =': '1 USD =',
    '保存并标记已核对': 'Save & mark checked',
    '自动获取最新汇率': 'Fetch latest rates',
    '没变，只标记已核对': 'Unchanged — just mark checked',
    '你的名字 / ID': 'Your name / ID',
    'Jar · 分装式生活费': 'Jar · Envelope budgeting',
    '点下面的按钮记第一笔。': 'Tap the button to add one.',
    '记满两天，这里会出现趋势': 'Two days in, a trend appears here',
    '还没有支出': 'No spending yet',
    // 记一笔
    '选择信封': 'Pick an envelope',
    '备注（可不填）': 'Note (optional)',
    '保存': 'Save',
    '保存并再来一笔': 'Save & add another',
    '删除这笔': 'Delete this entry',
    '改完之后': 'After saving',
    '已保存': 'Saved',
    '记好了，继续': 'Saved — keep going',
    '✓ 记好了，继续': '✓ Saved — keep going',
    '这笔之后': 'After this',
    '先在设置里加一个信封': 'Add an envelope in Settings first',
    '这笔之后，': 'After this, ',
    // 流水
    '本期已用': 'Spent this cycle',
    '搜索备注或金额': 'Search notes or amount', '全部': 'All',
    '没有匹配的记录': 'Nothing matches',
    '固定支出': 'Recurring', '添加固定支出': 'Add recurring', '编辑固定支出': 'Edit recurring',
    '名称': 'Name', '金额': 'Amount', '每月几号': 'Day of month', '币种': 'Currency',
    '确认入账': 'Record', '本期固定支出': 'Recurring this cycle',
    '点一下取消勾选，确认后会按设定日期记进账里。':
      'Tap to uncheck. Confirmed items land on their scheduled day.',
    '删除这条固定支出': 'Delete this recurring',
    '金额和信封都要填': 'Amount and envelope are required',
    '本期固定支出都确认过了': 'All recurring items confirmed',
    '已记': 'Recorded', '取消': 'Cancel', 'AI 订阅': 'AI subscription',
    '提醒': 'Reminder', '每天提醒时间': 'Daily reminder time',
    '同步': 'Sync', '邮箱': 'Email', '发送登录链接': 'Send sign-in link',
    '已登录': 'Signed in', '立即同步': 'Sync now', '退出登录': 'Sign out',
    '先填邮箱': 'Enter your email first', '已退出': 'Signed out',
    '登录链接已发送，去邮箱点开': 'Sign-in link sent — check your inbox',
    '同步中…': 'Syncing…', '同步完成': 'Synced',
    '发送失败：': 'Send failed: ', '同步失败：': 'Sync failed: ',
    '同步模块未加载。': 'Sync module not loaded.',
    '账目会同步到云端；换设备登录同一个邮箱即可取回。':
      'Entries sync to the cloud. Sign in with the same email on another device to get them back.',
    '点邮件里的链接会自动登回来。不登录也能正常记账，只是不备份。':
      'Tap the link in the email to sign in. You can keep using it without signing in — it just is not backed up.',
    '打开后台看数据': 'Open the dashboard',
    '登录链接': 'Sign-in link', '用链接登录': 'Sign in with link',
    '邮件里的链接': 'Link from the email',
    '先把邮件里的链接粘进来': 'Paste the link first',
    '登录失败：': 'Sign-in failed: ',
    '连接自检': 'Connection check', '（登录不上时点这里）': ' (tap here if sign-in fails)',
    '点邮件里的链接会自动登回来。如果跳到了别的域名，就把那条链接复制到这里。':
      'Tapping the email link signs you in. If it lands on another domain, paste that link here.',
    '密码': 'Password', '至少 6 位': '6+ characters', '登录': 'Sign in',
    '注册新账号': 'Create account',
    '不用收邮件，直接进。忘了密码就在 Supabase 后台重置。':
      'Signs in without email. Reset the password from the Supabase dashboard if you forget it.',
    '或者用邮件链接（免费版每小时限几封）：': 'Or use an email link (free tier sends only a few per hour):',
    '邮箱和密码都要填': 'Fill in both email and password',
    '账号已创建，已登录': 'Account created — you are signed in',
    '邮箱要填，密码至少 6 位': 'Enter an email and a password of at least 6 characters',
    '模式': 'Mode', '预算': 'Budget', '纯记账': 'Track only',
    '账本': 'Book', '新建账本': 'New book', '收入货币': 'Income currency',
    '汇率': 'Rates',
    '两个可以选一样的；不一样时按汇率换算显示。':
      'Both can be the same; when they differ, amounts convert by rate.',
    '创建': 'Create',
    '账本的币种组合建好后不能改。想换币种就新建一个，两个账本的记录互不影响。':
      'A book freezes its currency pair. To change currencies, create another book — records stay separate.',
    '币种建好后不能改，想换就再建一个。':
      'The currency pair is fixed once created. Make another book to change it.',
    '这个账本收支同币种，不需要换算。':
      'This book uses one currency for both sides — no conversion needed.',
    '账本建好了': 'Book created', '默认账本': 'Default book', '新账本': 'New book',
    '人民币账本': 'CNY book',
    '分类': 'Categories', '添加分类': 'Add category', '分类占比': 'By category',
    '分类（可改名，之后能增删）': 'Categories (rename now, edit later)',
    '本期已花': 'Spent this cycle', '总花费': 'Total spent',
    '已切到纯记账': 'Switched to tracking only', '已切到预算模式': 'Switched to budget mode',
    '预算模式会算「今天还能花」；纯记账只统计花了多少，不设上限。切换不丢数据。':
      'Budget mode computes "left today"; track-only just records spending with no cap. Switching keeps your data.',
    '预算模式帮你看「今天还能花多少」；纯记账只记花了多少，不设上限。':
      'Budget mode shows what is left today; track-only just records spending.',
    '导出日历提醒（.ics）': 'Export calendar reminder (.ics)',
    '网页不能在后台推送。导出后导入手机日历，每天到点提醒你记一笔。':
      'A web page cannot push in the background. Export this, add it to your phone calendar, and it will nudge you daily.',
    '已导出，用日历打开': 'Exported — open it with your calendar',
    '记一笔 · Jar': 'Add an entry · Jar',
    '今天花了多少？打开 Jar 记一笔，看一眼今天还能花多少。':
      'What did you spend today? Open Jar and add one.',
    '上期复盘': 'Last cycle',
    '结余': 'Left over', '超支': 'Over',
    '花了': 'spent',
    '信封完成情况': 'Envelope results',
    '数字': 'Numbers',
    '记账天数': 'Days logged', '日均花费': 'Daily average',
    '最贵的一天': 'Most expensive day', '比上期': 'vs last cycle',
    '回到今日': 'Back to today', '返回': 'Back',
    '超过了': 'Over by', '没超支，存下了': 'No overspend — kept',
    '删除': 'Delete',
    // 设置
    '你': 'You', '名字 / ID': 'Name / ID', '应用名': 'App name',
    '周期': 'Cycle', '到账方式': 'Arrival', '每月固定日': 'Monthly', '每隔 N 天': 'Every N days',
    '每月到账日': 'Day of month', '间隔天数': 'Interval (days)',
    '当前一期': 'Current cycle',
    '现在开始新一期': 'Start a new cycle',
    '货币': 'Currency', '生活费货币': 'Income currency', '花销货币': 'Spending currency',
    '上次核对': 'Last checked',
    '现在核对': 'Check now',
    '自动汇率': 'Auto rates', '自动获取': 'Auto fetch', '上次获取': 'Last fetched',
    '上次失败': 'Last error', '立即获取最新汇率': 'Fetch latest rates',
    '开 · 每 12 小时': 'On · every 12h', '关 · 只手动': 'Off · manual',
    '本期生活费': 'Allowance this cycle', '折合': 'Converted',
    '合计': 'Total',
    '添加信封': 'Add envelope',
    '信封名称': 'Envelope name',
    '信封分配额度': 'Envelope allocation',
    '本期信封预算': 'Envelope budget this cycle',
    '导出数据（JSON）': 'Export data (JSON)', '导入数据': 'Import data',
    '复制备份（换站时用）': 'Copy backup (for moving)',
    '从剪贴板恢复': 'Restore from clipboard',
    '已复制，去新站点粘贴': 'Copied — paste on the new site',
    '复制失败，用「导出数据」吧': 'Copy failed — use Export instead',
    '剪贴板里没有有效的备份': 'No valid backup in clipboard',
    '清空全部数据': 'Erase all data',
    '数据只存在这台设备的浏览器里。换设备或清缓存会丢，建议每周导出一次。':
      'Data lives only in this browser. Changing device or clearing cache loses it — export weekly.',
    '不收集任何账目数据。匿名统计默认关闭；即使开启，也只记录页面访问次数和「完成设置 / 记一笔」两个动作，不含金额、备注、分类。开启「请勿追踪」时不发任何统计。':
      'No transaction data is collected. Anonymous analytics is off by default; even when enabled it only counts page views and two actions (setup done, entry added) — no amounts, notes, or categories. Nothing is sent with Do Not Track on.',
    '换域名先导出数据，再到新域名导入；云同步则登录同一账号后点「立即同步」。':
      'Changing domains: export your data and import it on the new one. For cloud sync, sign in with the same account and tap “Sync now”.',
    '导入会覆盖本机当前账本，建议先导出备份。继续？':
      'Importing will overwrite this device’s current ledger. Export a backup first. Continue?',
    // 首次设置
    '先定个预算': 'Set your budget',
    '把这个月的钱分进几个信封。设一次就好，之后每期到账只需确认金额。':
      'Split this month into a few envelopes. Set it once; each cycle you only confirm the amount.',
    '先把自己放进罐子里': 'Set your budget',
    '剩余可分配': 'Left to allocate',
    '剩余': 'Left',
    '补': 'Fill',
    '补足剩余': 'Fill with the remainder',
    '设一次就行。之后每期到账，确认金额，剩下的交给它算。':
      'Set it once. Each cycle you just confirm the amount — the rest is arithmetic.',
    '生活费': 'Allowance',
    '汇率（手动）': 'Rates (manual)',
    '信封（可改名，之后能增删）': 'Envelopes (rename now, edit later)',
    '已分配': 'Allocated', '未分配': 'Unallocated',
    '开始': 'Start',
    // 提示
    '记好了': 'Saved',
    '删掉了': 'Deleted',
    '已删除': 'Deleted',
    '撤销': 'Undo',
    '汇率已更新': 'Rates updated',
    '正在获取…': 'Fetching…',
    '获取失败，沿用上次': 'Fetch failed, using last values',
    '自动汇率失败，沿用上次': 'Auto rates failed, using last values',
    '汇率已自动更新': 'Rates auto-updated',
    '到账日已更新': 'Payday updated',
    '生活费已更新': 'Allowance updated',
    '已更新': 'Updated',
    '已标记': 'Marked',
    '上期没超支，继续保持 🎉': 'No overspend last cycle — keep it up 🎉',
    '预算设好了 🎉': 'Budget set 🎉',
    '改名了': 'Renamed',
    '加了一个，改名吧': 'Added — rename it',
    '这个信封已经有记录了，删不了': 'This envelope has entries — cannot delete',
    '清空所有账目和设置？这个操作不能撤销。': 'Erase all data and settings? This cannot be undone.',
    '清空这台设备上的所有账目和设置，并退出同步登录？云端已有的备份不会被删除。':
      'Erase all data and settings on this device and sign out of sync? Your cloud backup will not be deleted.',
    '导入成功': 'Imported', '导入失败：不是有效的备份文件': 'Import failed: not a valid backup',
    '保存失败：存储空间不足': 'Save failed: storage full',
    '本期就是今天开始的': 'This cycle already started today',
    '新的一期开始了': 'New cycle started',
    '好了，开始记吧': 'Done — start tracking',
    '这个信封已经有记录了，删不了。': 'This envelope has entries.',
    '页面出错了': 'Something broke',
    '把这段文字发给我就能定位。也可以清空数据重来。':
      'Send me this text and I can trace it. You can also erase the data and retry.',
    '清空数据并重试': 'Erase data and retry',
    '请勿追踪': 'Do Not Track',
    // 货币名
    '港元': 'HKD', '人民币': 'CNY', '美元': 'USD',
    // 兜底与提示
    '朋友': 'friend', '记录': 'Entry', '新信封': 'New envelope',
    '怎么称呼你': 'What should I call you', '换颜色': 'Change colour', '主导航': 'Main navigation',
    '本期每日花费折线': 'Daily spending chart',
    '浏览器不支持 fetch': 'Browser lacks fetch', '返回结构不符': 'Unexpected response',
    '格式不对': 'Bad format', '未知错误': 'Unknown error',
    // 操作反馈
    '本期开始记账': 'Cycle started',
    '核对汇率': 'Check rates', '汇率已核对': 'Rates checked', '已标记核对': 'Marked as checked',
    '已更新：': 'Updated: ', '已获取：': 'Fetched: ', '获取失败，手动填吧': 'Fetch failed — fill manually',
    '已开启自动汇率': 'Auto rates on', '已关闭，改为手动': 'Off — manual mode',
    '间隔已更新，下一期起生效': 'Interval updated — takes effect next cycle',
    '到账方式已更新': 'Arrival mode updated',
    '吃饭': 'Food', '买菜日用': 'Groceries', '交通订阅': 'Transport',
    '吃飯': 'Food', '買菜日用': 'Groceries', '交通訂閱': 'Transport',
    // 截图记账
    '截图记账': 'Screenshots', '准备识别…': 'Preparing…',
    '图片只在本机识别，不会上传；识别后还需要你点确认才会入账。':
      'Images are read on this device only and are never uploaded. Nothing is added until you confirm.',
    '正在加载中文识别模型…': 'Loading the Chinese recognition model…',
    '识别没有完成': 'Recognition did not finish',
    '识别模块没有加载': 'Recognition module did not load',
    '请检查网络后重试，或者手动记一笔。': 'Check your connection and try again, or add an entry manually.',
    '没有识别到完整的付款': 'No complete payments found',
    '请换一张清晰的微信支付截图，或者手动记一笔。':
      'Try a clearer WeChat Pay screenshot, or add an entry manually.',
    '重新选择': 'Choose again', '重试': 'Retry', '入账所选': 'Add selected', '计入': 'Include',
    '金额（人民币）': 'Amount (CNY)', '商户 / 备注': 'Merchant / note', '时间': 'Time',
    '微信支付': 'WeChat Pay', '金额要大于 0': 'Amount must be greater than 0',
    '引擎加载失败': 'Recognition engine failed to load', '图片读取失败': 'Could not read that image',
    '请选择信封': 'Choose an envelope', '时间格式不对': 'Invalid date and time',
    '还没有勾选要入账的截图': 'No screenshots are selected to add',
    '截图没带这笔的时间，先按现在，可改。':
      'The screenshot had no time for this payment. It is set to now; you can change it.',
    '本批有同额退款，可能已退回；先未勾选，请确认。':
      'This batch has a refund for the same amount. It is unchecked in case it was refunded — please confirm.',
    '可能已记过：已先取消勾选。': 'Possibly already recorded: unchecked for now.',
    '这笔金额识别把握较低，请核对。': 'The amount was read with low confidence — please check it.',
    '本批有退款通知：如果原付款也在截图里，请取消勾选那一笔。':
      'This batch has refund notices. If the original payment is also in the screenshots, uncheck it.',
    '首次使用需下载识别引擎（约 8MB），之后会缓存，可离线使用。':
      'First use downloads the recognition engine (about 8 MB). It is then cached and works offline.',
    '识别超时了，请重试；如果还是不行，可以先手动记一笔。':
      'Recognition timed out. Retry, or add an entry manually if it keeps failing.',
    // v45：苹果「从图像中提取文本」（快捷指令 / 实况文本）粘贴导入
    '在本机识别，首次需下载约 8MB 识别引擎。':
      'On-device recognition downloads about 8 MB of engine data the first time.',
    '选择截图 · 本机识别': 'Choose screenshots · on-device',
    '用 iPhone「快捷指令」的实况文本从截图提取文字，不下载 OCR 引擎；需先运行一次快捷指令。':
      'Use Live Text in an iPhone Shortcut to extract text from screenshots — no OCR download; run the shortcut first.',
    '粘贴苹果识别文字': 'Paste Apple-recognised text',
    '在 iPhone 上用「快捷指令」的「从图像中提取文本」读截图，复制文字后粘贴到这里。一次可以粘贴多张截图的文字。':
      'On iPhone, use the Shortcuts action “Extract Text from Image” on your screenshots, copy the text, then paste it here. You can paste text from several screenshots at once.',
    '在这里粘贴识别出的文字…': 'Paste the recognised text here…',
    '读取剪贴板': 'Read clipboard',
    '识别这些文字': 'Read this text',
    '怎么用 Siri / 快捷指令提取文字？': 'How do I extract text with Siri / Shortcuts?',
    '打开「快捷指令」→ 新建快捷指令，命名「Jar 识别」。':
      'Open Shortcuts → new shortcut, name it “Jar OCR”.',
    '添加「从图像中提取文本」；先选一张截图（或用「截屏」动作拍下当前屏幕）。':
      'Add “Extract Text from Image”; pick a screenshot (or add “Take Screenshot” first).',
    '添加「拷贝到剪贴板」，保存。': 'Add “Copy to Clipboard” and save.',
    '对 Siri 说「运行 Jar 识别」，回到 Jar 点「读取剪贴板」。':
      'Say “Run Jar OCR” to Siri, then come back to Jar and tap “Read clipboard”.',
    '剪贴板里没有文字': 'The clipboard has no text',
    '请长按输入框粘贴文字': 'Touch and hold the text box to paste, or type the text.',
    '请先粘贴识别出的文字': 'Paste the recognised text first',
    '没有识别到完整的付款。请确认粘贴的是微信支付截图里的文字。':
      'No complete payment was found. Make sure the pasted text is from a WeChat Pay screenshot.',
    // v47：截图核对里手动改汇率
    '汇率（1 人民币 =）': 'Rate (1 CNY =)',
    '汇率要大于 0': 'Rate must be greater than 0',
    '汇率可改，只影响这一笔，不改设置。': 'Rate is editable per entry — it does not change your saved settings.',
  };

  const RULES_EN = [
    [/^第 (\d+) 天 \/ 共 (\d+) 天 · 日均 (.+)$/, 'Day $1 of $2 · avg $3'],
    [/^记账 (\d+) 天 · (\d+) 笔$/, '$1 days · $2 entries'],
    [/^共 (\d+) 个分类$/, '$1 categories'],
    [/^切到「(.+)」$/, 'Switched to "$1"'],
    [/^花了 (.+) \/ (.+)$/, 'spent $1 of $2'],
    [/^平均每天 (.+)，记账 (\d+) 天。$/, 'Avg $1/day, logged $2 days.'],
    [/^每月 (\d+) 号$/, 'Monthly on $1'],
    [/^已记 (\d+) 笔$/, 'Recorded $1'],
    [/^确认入账（(\d+)）$/, 'Record ($1)'],
    [/^固定支出 (\d+) 笔待确认 · (.+)$/, '$1 recurring pending · $2'],
    [/^(.+) → (.+) · 花了 (.+) \/ (.+)$/, '$1 → $2 · spent $3 of $4'],
    [/^超过了 (.+)，下期从超支最多的信封里挪一点。$/, 'Over by $1 — move some from the tightest envelope next cycle.'],
    [/^没超支，存下了 (.+)。$/, 'No overspend — kept $1.'],
    [/^(\d+) \/ (\d+) 天$/, '$1 / $2 days'],
    [/^上期复盘 · (.+)$/, 'Last cycle · $1'],
    [/^([+-]?\d+)%（(.+)）$/, '$1% ($2)'],
    [/^（≈ (.+)）· 这笔之后，(.+)剩 (.+)$/, '(≈ $1) · After this, $2: $3 left'],
    [/^改完之后，(.+)剩 (.+)$/, 'After saving, $1: $2 left'],
    [/^这笔之后，(.+)剩 (.+)$/, 'After this, $1: $2 left'],
    [/^✓ 记好了 · (.+)$/, '✓ Saved · $1'],
    [/^✅ 已划走$/, '✅ Set aside'],
    [/^(.+)（手动）$/, '$1 (manual)'],
    [/^本期第 (\d+) 天 \/ 共 (\d+) 天 · 剩 (\d+) 天$/, 'Day $1 of $2 · $3 days left'],
    [/^本期第 (\d+) 天 \/ 共 (\d+) 天$/, 'Day $1 of $2'],
    [/^本期已用 (.+)$/, 'Spent $1'],
    [/^已用 (.+) \/ (.+)（(\d+)%）$/, 'Spent $1 of $2 ($3%)'],
    [/^已用 (.+)$/, 'Spent $1'],
    [/^日均 (.+) · 最高 (.+)$/, 'Avg $1 · Peak $2'],
    [/^日均 (.+)$/, '$1/day'],
    [/^剩 (.+) \/ (.+)$/, '$1 left / $2'],
    [/^剩 (.+)$/, '$1 left'],
    [/^超支 (.+)$/, 'Over $1'],
    [/^(\d+) 月 (\d+) 日 · (.+)$/, '$1/$2 · $3'],
    [/^1 月 (\d+) 日$/, 'Jan $1'], [/^2 月 (\d+) 日$/, 'Feb $1'],
    [/^3 月 (\d+) 日$/, 'Mar $1'], [/^4 月 (\d+) 日$/, 'Apr $1'],
    [/^5 月 (\d+) 日$/, 'May $1'], [/^6 月 (\d+) 日$/, 'Jun $1'],
    [/^7 月 (\d+) 日$/, 'Jul $1'], [/^8 月 (\d+) 日$/, 'Aug $1'],
    [/^9 月 (\d+) 日$/, 'Sep $1'], [/^10 月 (\d+) 日$/, 'Oct $1'],
    [/^11 月 (\d+) 日$/, 'Nov $1'], [/^12 月 (\d+) 日$/, 'Dec $1'],
    [/^(\d+) 天前$/, '$1 days ago'],
    [/^正在识别第 (\d+) \/ (\d+) 张…$/, 'Reading image $1 of $2…'],
    [/^正在准备第 (\d+) \/ (\d+) 张截图…$/, 'Preparing image $1 of $2…'],
    [/^识别到 (\d+) 笔付款，共 (.+)。$/, 'Found $1 payments, totaling $2.'],
    [/^已忽略：(\d+) 条提现通知、(\d+) 条退款通知。$/, 'Ignored: $1 withdrawal notices and $2 refund notices.'],
    [/^有 (\d+) 笔付款通知被截断或金额没读清，未列入。$/, '$1 payment notices were cut off or unreadable and are not included.'],
    [/^其中 (\d+) 笔金额把握较低，请重点核对。$/, '$1 amounts were read with low confidence — please check them.'],
    [/^已合并 (\d+) 条重复通知。$/, 'Merged $1 duplicate notices.'],
    [/^已从截图记了 (\d+) 笔$/, 'Added $1 entries from screenshots'],
    [/^你好，(.+)$/, 'Hi, $1'],
    [/^(\d+) 月 (\d+) 日$/, '$1/$2'],
  ];

  /* 繁中：字级转换 + 少量词级修正 */
  const HANT = {
    '设': '設', '记': '記', '账': '賬', '笔': '筆', '汇': '匯', '额': '額', '费': '費',
    '应': '應', '录': '錄', '删': '刪', '输': '輸', '选': '選', '择': '擇', '这': '這',
    '个': '個', '还': '還', '没': '沒', '们': '們', '时': '時', '间': '間', '开': '開',
    '关': '關', '数': '數', '据': '據', '导': '導', '备': '備', '饭': '飯', '买': '買',
    '订': '訂', '阅': '閱', '总': '總', '结': '結', '余': '餘', '当': '當', '货': '貨',
    '对': '對', '频': '頻', '动': '動', '获': '獲', '败': '敗', '确': '確', '认': '認',
    '页': '頁', '错': '錯', '试': '試', '储': '儲', '间': '間', '顿': '頓', '钱': '錢',
    '仅': '僅', '统': '統', '计': '計', '访': '訪', '问': '問', '额': '額', '点': '點',
    '击': '擊', '类': '類', '别': '別', '开': '開', '关': '關', '设': '設', '置': '置',
  };
  const HANT_PHRASES = [
    ['默认', '預設'], ['视频', '影片'], ['软件', '軟件'], ['信息', '資訊'],
    ['保存', '儲存'], ['导入', '匯入'], ['导出', '匯出'], ['数据', '數據'],
  ];

  const lang0 = 'zh-Hans';
  let lang = lang0;

  function detect() {
    const n = (navigator.language || 'zh-Hans').toLowerCase();
    if (n.startsWith('zh')) {
      if (/hant|hk|tw|mo/.test(n)) return 'zh-Hant';
      return 'zh-Hans';
    }
    return 'en';
  }

  function toHant(s) {
    let out = s.replace(/[\u4e00-\u9fff]/g, c => HANT[c] || c);
    HANT_PHRASES.forEach(([a, b]) => { out = out.split(a).join(b); });
    return out;
  }

  function translateText(raw) {
    const s = raw.trim();
    if (!s) return raw;
    if (lang === 'zh-Hans') return raw;
    if (lang === 'zh-Hant') return toHant(raw);
    const exact = EN[s];
    if (exact) return raw.replace(s, exact);
    for (const [re, rep] of RULES_EN) {
      if (re.test(s)) return raw.replace(s, s.replace(re, rep));
    }
    return raw;
  }

  /* 原文存在节点上，每次从原文翻译 —— 否则繁→英会叠加出错 */
  function apply(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const jobs = [];
    let n;
    while ((n = walker.nextNode())) {
      if (n.parentNode && /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) continue;
      if (n.__i18nOrig == null) n.__i18nOrig = n.nodeValue;
      const out = translateText(n.__i18nOrig);
      if (out !== n.nodeValue) jobs.push([n, out]);
    }
    jobs.forEach(([node, out]) => { node.nodeValue = out; });

    if (root.querySelectorAll) {
      root.querySelectorAll('[placeholder]').forEach(el => {
        if (el.__i18nPh == null) el.__i18nPh = el.getAttribute('placeholder');
        const out = translateText(el.__i18nPh);
        if (out !== el.getAttribute('placeholder')) el.setAttribute('placeholder', out);
      });
      root.querySelectorAll('[aria-label]').forEach(el => {
        if (el.__i18nAria == null) el.__i18nAria = el.getAttribute('aria-label');
        const out = translateText(el.__i18nAria);
        if (out !== el.getAttribute('aria-label')) el.setAttribute('aria-label', out);
      });
    }
  }

  global.I18n = {
    LANGS,
    detect,
    get lang() { return lang; },
    set(v) { lang = LANGS.some(l => l.id === v) ? v : 'zh-Hans'; },
    t(s) {
      if (lang === 'zh-Hant') return toHant(s);
      if (lang === 'en') return EN[s] || s;
      return s;
    },
    apply,
    probe(s) { return translateText(String(s)); },
  };
})(window);
