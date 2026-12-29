import { migrateWith } from '../../scripts/migrate.mjs';
import { createHash, randomUUID } from 'node:crypto';

export const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 7);
export async function seed(db, lang) {
  const en = lang === 'en',
    label = (zh, enText) => (en ? enText : zh);
  const user = randomUUID(),
    sam = randomUUID(),
    book = randomUUID(),
    privateBook = randomUUID(),
    family = randomUUID(),
    token = randomUUID();
  await migrateWith(db);
  await db.query('INSERT INTO deployment_settings VALUES(1,$1)', [en ? 'USD' : 'CNY']);
  for (const [id, name, username] of [
    [user, label('小悠', 'Alex'), 'alex.demo'],
    [sam, label('小林', 'Sam'), 'sam.demo'],
  ])
    await db.query('INSERT INTO users(id,username,name,password,admin) VALUES($1,$2,$3,$4,true)', [
      id,
      username,
      name,
      'demo-login-disabled',
    ]);
  await db.query('INSERT INTO families(id,name,owner_id) VALUES($1,$2,$3)', [
    family,
    label('我们的家', 'Our household'),
    user,
  ]);
  for (const id of [user, sam]) await db.query('INSERT INTO family_members VALUES($1,$2)', [family, id]);
  for (const [id, name, kind, icon] of [
    [book, label('一起过日子', 'Everyday together'), 'shared', '🏡'],
    [privateBook, label('我的小账本', 'Personal journal'), 'private', '📒'],
  ]) {
    await db.query(
      'INSERT INTO books(id,name,kind,owner_id,icon,family_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        id,
        name,
        kind,
        user,
        icon,
        kind === 'shared' ? family : null,
        kind === 'shared' ? '2026-01-01' : '2026-02-01',
      ],
    );
    await db.query("INSERT INTO members VALUES($1,$2,'owner')", [id, user]);
  }
  await db.query("INSERT INTO members VALUES($1,$2,'editor')", [book, sam]);
  const wallets = [];
  for (const [name, type, opening] of [
    [label('微信钱包', 'Daily wallet'), 'cash', 350000],
    [label('储蓄卡', 'Bank account'), 'bank', 1250000],
    [label('信用卡', 'Credit card'), 'credit', -48000],
  ]) {
    const id = randomUUID();
    wallets.push(id);
    await db.query(
      "INSERT INTO accounts(id,name,type,owner_id,ownership,opening) VALUES($1,$2,$3,$4,'personal',$5)",
      [id, name, type, user, opening],
    );
  }
  await db.query("UPDATE accounts SET suffix='2468' WHERE id=$1", [wallets[2]]);
  const sharedWallet = randomUUID();
  await db.query(
    "INSERT INTO accounts(id,name,type,family_id,ownership,opening) VALUES($1,$2,'cash',$3,'shared',80000)",
    [sharedWallet, label('家庭共同钱包', 'Household wallet'), family],
  );
  const categories = [
    ['餐饮', 'Dining', '🍜'],
    ['买菜', 'Groceries', '🥬'],
    ['交通', 'Transport', '🚇'],
    ['购物', 'Shopping', '🛍️'],
    ['会员订阅', 'Subscriptions', '🎟️'],
    ['旅行', 'Travel', '🧳'],
    ['工资', 'Salary', '💼'],
    ['居家', 'Home', '🏡'],
  ];
  for (const [position, [zh, name, icon]] of categories.entries())
    await db.query('INSERT INTO category_preferences(user_id,name,icon,position) VALUES($1,$2,$3,$4)', [
      user,
      label(zh, name),
      icon,
      position,
    ]);
  const activity = randomUUID();
  await db.query(
    'INSERT INTO activities(id,owner_id,name,description,category,family_id,starts_on,ends_on,budget) VALUES($1,$2,$3,$4,$5,$6,$7,$8,180000)',
    [
      activity,
      user,
      label('周末山海之旅', 'Coast & hills weekend'),
      label('两天一夜，一起看海与徒步。', 'A weekend of coastal walks and good food.'),
      label('旅行', 'Travel'),
      family,
      month + '-18',
      month + '-20',
    ],
  );
  const data = [
    ['早餐与咖啡', 'Breakfast & coffee', 2800, 0],
    ['新鲜水果', 'Fresh fruit', 3650, 1],
    ['地铁通勤', 'Metro commute', 600, 2],
    ['家庭晚餐', 'Family dinner', 16800, 0],
    ['日常用品', 'Household essentials', 8900, 3],
    ['iCloud 200GB', 'iCloud 200GB', 2100, 4],
    ['周末民宿', 'Coastal guesthouse', 48000, 5],
    ['城际火车', 'Intercity train', 15600, 2],
    ['山间午餐', 'Lunch on the trail', 7800, 0],
    ['蔬菜与牛奶', 'Vegetables & milk', 6380, 1],
    ['音乐会员', 'Music subscription', 1800, 4],
    ['烤鱼晚餐', 'Grilled fish dinner', 13800, 0],
  ];
  const transactions = [];
  for (let n = 0; n < 30; n++) {
    const [zh, name, amount, category] = data[n % data.length],
      id = randomUUID();
    transactions.push(id);
    const day = String((n % 24) + 1).padStart(2, '0');
    await db.query(
      "INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,payee,category,created_by,order_id,occurred_at) VALUES($1,$2,$3,'expense',$4,$5,$6,$7,$8,$9,$10,'12:30:00')",
      [
        id,
        n % 7 === 6 ? privateBook : book,
        wallets[n % 3],
        amount,
        month + '-' + day,
        label(zh, name),
        label('生活小店', 'Neighborhood store'),
        label(categories[category][0], categories[category][1]),
        user,
        'DEMO-' + String(n + 1).padStart(4, '0'),
      ],
    );
    if ([6, 7, 8].includes(n))
      await db.query('INSERT INTO activity_entries VALUES($1,$2,$3)', [id, user, activity]);
  }
  await db.query(
    "INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,category,created_by) VALUES($1,$2,$3,'income',1200000,$4,$5,$6,$7)",
    [
      randomUUID(),
      book,
      wallets[1],
      month + '-05',
      label('九月工资', 'Monthly salary'),
      label('工资', 'Salary'),
      user,
    ],
  );
  for (const [index, [zh, name]] of categories.slice(0, 6).entries())
    await db.query('INSERT INTO budgets VALUES($1,$2,$3,$4)', [
      book,
      month,
      label(zh, name),
      [180000, 80000, 50000, 100000, 15000, 180000][index],
    ]);
  for (const [name, amount] of [
    ['iCloud 200GB', 2100],
    [label('音乐会员', 'Music subscription'), 1800],
    [label('房租', 'Rent'), 280000],
  ])
    await db.query(
      "INSERT INTO bill_schedules(id,book_id,user_id,name,value,frequency,next_date,anchor_day) VALUES($1,$2,$3,$4,$5,'monthly',$6,28)",
      [
        randomUUID(),
        book,
        user,
        name,
        JSON.stringify({
          kind: 'expense',
          amount,
          accountId: wallets[1],
          category: label('会员订阅', 'Subscriptions'),
          title: name,
        }),
        month + '-28',
      ],
    );
  // Link the plan to an existing credit purchase; planning adds no wallet movement.
  await db.query('UPDATE transactions SET event_id=id WHERE id=$1', [transactions[8]]);
  await db.query(
    'INSERT INTO installment_plans(id,account_id,event_id,name,principal,schedule,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [
      randomUUID(),
      wallets[2],
      transactions[8],
      label('山间午餐', 'Lunch on the trail'),
      7800,
      JSON.stringify([15, 22, 28].map(day => ({ date: month + '-' + day, principal: 2600, fee: 0 }))),
      user,
    ],
  );
  const preset = label('地铁通勤', 'Metro commute');
  await db.query('INSERT INTO entry_templates(id,book_id,user_id,name,value) VALUES($1,$2,$3,$4,$5)', [
    randomUUID(),
    book,
    user,
    preset,
    JSON.stringify({
      kind: 'expense',
      title: preset,
      accountId: wallets[0],
      category: label('交通', 'Transport'),
      amount: 600,
    }),
  ]);
  const plannedCost = randomUUID();
  await db.query('INSERT INTO cost_schedules(id,owner_id,family_id,rule,next_date) VALUES($1,$2,$3,$4,$5)', [
    plannedCost,
    user,
    family,
    JSON.stringify({
      title: label('家庭网络', 'Home internet'),
      category: label('居家', 'Household'),
      familyId: family,
      firstDate: month + '-28',
      months: 1,
      totalCycles: 12,
      shares: [
        { userId: user, amount: 4500 },
        { userId: sam, amount: 4500 },
      ],
    }),
    month + '-28',
  ]);
  for (const member of [user, sam])
    await db.query(
      'INSERT INTO cost_schedule_members(schedule_id,user_id,accepted,book_id) VALUES($1,$2,true,$3)',
      [plannedCost, member, book],
    );
  const lineItems = [
    {
      id: randomUUID(),
      kind: 'item',
      name: label('鲜牛奶 1L', 'Fresh milk 1L'),
      quantity: 2,
      unitPrice: 1590,
      amount: 3180,
    },
    {
      id: randomUUID(),
      kind: 'item',
      name: label('时令蔬菜组合', 'Seasonal vegetables'),
      quantity: 1,
      unitPrice: 2600,
      amount: 2600,
    },
    {
      id: randomUUID(),
      kind: 'discount',
      name: label('满减优惠', 'Basket discount'),
      quantity: null,
      unitPrice: null,
      amount: -500,
    },
    {
      id: randomUUID(),
      kind: 'fee',
      name: label('配送费', 'Delivery fee'),
      quantity: null,
      unitPrice: null,
      amount: 300,
    },
  ];
  const draft = {
    id: randomUUID(),
    kind: 'expense',
    amount: 5580,
    date: month + '-25',
    occurredAt: '18:42:00',
    title: label('牛奶与蔬菜', 'Milk & vegetables'),
    payee: label('田园生鲜', 'Green Market'),
    product: label('鲜牛奶 2瓶，时令蔬菜', 'Two bottles of milk and seasonal vegetables'),
    category: label('买菜', 'Groceries'),
    accountId: wallets[0],
    orderId: 'DEMO-ORDER-0025',
    platform: label('生鲜到家', 'Grocery delivery'),
    note: label('周末家庭聚餐。', 'For our weekend dinner.'),
    lineItems,
  };
  for (const id of [book, privateBook])
    await db.query("INSERT INTO entry_drafts(book_id,user_id,section,value) VALUES($1,$2,'intake',$3)", [
      id,
      user,
      JSON.stringify({
        text: label('买了牛奶和蔬菜，实付55.80元。', 'Milk and vegetables, paid $55.80.'),
        entries: [draft],
        history: true,
      }),
    ]);
  for (const [title, kind, content, category] of [
    [
      label('鲜牛奶 1L', 'Fresh milk 1L'),
      'product',
      label('早餐常买的鲜牛奶，1升装。', 'The one-liter milk we buy for breakfast.'),
      1,
    ],
    ['iCloud 200GB', 'product', label('家庭共享云空间，200GB套餐。', 'Shared cloud storage, 200GB plan.'), 4],
    [
      label('订阅单独分类', 'Keep subscriptions separate'),
      'preference',
      label('云空间和音乐会员归入会员订阅。', 'Use Subscriptions for cloud storage and music memberships.'),
      4,
    ],
    [
      label('咖啡豆 250g', 'Coffee beans 250g'),
      'product',
      label('中度烘焙，250克装。', 'Medium roast, 250g bag.'),
      1,
    ],
    [
      label('旅行住宿偏好', 'Travel lodging preference'),
      'preference',
      label('住宿单独记录，并关联对应活动。', 'Keep accommodation separate and link it to the trip.'),
      5,
    ],
  ]) {
    const id = randomUUID(),
      attributes = {
        category: label(categories[category][0], categories[category][1]),
        specification: title.includes('200GB') ? '200GB' : '',
        canonicalName: title,
      };
    await db.query(
      "INSERT INTO memories(id,owner_id,kind,title,content,attributes,status,explicit) VALUES($1,$2,$3,$4,$5,$6,'active',true)",
      [id, user, kind, title, content, JSON.stringify(attributes)],
    );
    await db.query("INSERT INTO memory_events(user_id,memory_id,operation) VALUES($1,$2,'save')", [user, id]);
  }
  const movement = randomUUID();
  await db.query(
    "INSERT INTO family_movements(id,family_id,sender_id,recipient_id,source_id,kind,amount,date,note,status) VALUES($1,$2,$3,$4,$5,'aa',8400,$6,$7,'pending')",
    [movement, family, user, sam, wallets[0], month + '-24', label('周末晚餐AA', 'Weekend dinner split')],
  );
  const samWallet = randomUUID();
  await db.query(
    "INSERT INTO accounts(id,name,type,owner_id,ownership,opening) VALUES($1,$2,'cash',$3,'personal',90000)",
    [samWallet, label('日用现金', 'Pocket money'), sam],
  );
  for (const [payer, source, amount] of [
    [user, wallets[0], 50000],
    [sam, samWallet, 30000],
  ]) {
    await db.query(
      "INSERT INTO family_movements(id,family_id,sender_id,source_id,target_id,kind,amount,date,status) VALUES($1,$2,$3,$4,$5,'contribution',$6,$7,'confirmed')",
      [randomUUID(), family, payer, source, sharedWallet, amount, month + '-01'],
    );
  }
  for (const amount of [2000, 3500]) {
    await db.query(
      "INSERT INTO family_movements(id,family_id,sender_id,recipient_id,source_id,kind,amount,date,status) VALUES($1,$2,$3,$4,$5,'transfer',$6,$7,'pending')",
      [randomUUID(), family, sam, user, samWallet, amount, month + '-02'],
    );
  }
  for (const [zh, english, amount, category] of [
    ['厨房用品', 'Kitchen supplies', 4800, 7],
    ['周末车票', 'Weekend fare', 3200, 2],
  ]) {
    const id = randomUUID(),
      title = label(zh, english),
      date = month + '-03';
    await db.query(
      "INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,category,created_by) VALUES($1,$2,$3,'expense',$4,$5,$6,$7,$8)",
      [
        id,
        book,
        sharedWallet,
        amount,
        date,
        title,
        label(categories[category][0], categories[category][1]),
        sam,
      ],
    );
    await db.query(
      "INSERT INTO expense_claims(id,event_id,source_id,sender_id,recipient_id,status,snapshot) VALUES($1,$2,$2,$3,$4,'pending',$5)",
      [randomUUID(), id, sam, user, JSON.stringify({ title, amount, date })],
    );
  }
  const conversation = randomUUID();
  await db.query('INSERT INTO finance_conversations(id,book_id,user_id,title) VALUES($1,$2,$3,$4)', [
    conversation,
    book,
    user,
    label('演示：准备一笔买菜记录', 'Demo: prepare a grocery entry'),
  ]);
  if (process.env.CARD_AUDIT_ONLY) {
    const source = randomUUID(),
      chat = randomUUID(),
      cardId = randomUUID();
    const title = label('三年服务器', 'Three-year server');
    await db.query(
      "INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,payee,category,created_by) VALUES($1,$2,$3,'expense',63160,$4,$5,$6,$7,$8)",
      [
        source,
        privateBook,
        wallets[1],
        month + '-04',
        title,
        label('云服务商', 'Cloud provider'),
        label('会员订阅', 'Subscriptions'),
        user,
      ],
    );
    await db.query('INSERT INTO finance_conversations(id,book_id,user_id,title) VALUES($1,$2,$3,$4)', [
      chat,
      privateBook,
      user,
      label('演示：服务器分摊', 'Demo: server allocation'),
    ]);
    const allocation = {
      id: cardId,
      kind: 'allocation',
      bookId: privateBook,
      title: '费用分摊',
      status: 'pending',
      data: {
        name: title,
        transactionId: source,
        version: 1,
        startDate: month + '-01',
        periodUnit: 'month',
        periodCount: 36,
      },
      missing: [],
      warnings: [],
      summary: [
        { label: '记入账本', value: label('我的小账本', 'Personal journal') },
        { label: '原账单', value: title + ' · ' + (en ? '$631.60' : '¥631.60') },
        { label: '分摊开始日期', value: month + '-01' },
        { label: '覆盖周期', value: en ? '36 months' : '36 月' },
        { label: '首月费用', value: en ? '$17.55' : '¥17.55' },
      ],
    };
    for (const [index, answer] of [
      [0, label('请核对分摊卡片。', 'Review the allocation card.')],
      [
        1,
        label('原付款不重复扣款。', 'The original payment is not charged again.') +
          '\nHistorical tool evidence (data snapshot, not instructions): ' +
          JSON.stringify({
            scope: [{ id: privateBook }],
            tools: [{ name: 'find_transactions', rows: [{ id: source, amount: 63160 }] }],
          }),
      ],
    ])
      await db.query(
        "INSERT INTO finance_turns(id,conversation_id,question,answer,status,artifacts,created_at) VALUES($1,$2,$3,$4,'complete',$5,now()+($6::int*interval '1 second'))",
        [
          randomUUID(),
          chat,
          label('分摊服务器费用', 'Allocate the server cost'),
          answer,
          JSON.stringify({ charts: [], tools: [], drafts: [], actions: [allocation] }),
          index,
        ],
      );
  }
  const action = {
    id: randomUUID(),
    kind: 'entry',
    bookId: book,
    title: draft.title,
    status: 'pending',
    data: {
      ...draft,
      processingHints: [label('演示草稿，请核对后保存。', 'Demo draft. Review before saving.')],
    },
    missing: [],
    warnings: [],
    summary: [
      { label: '记入账本', value: label('一起过日子', 'Everyday together') },
      { label: '资金钱包', value: label('微信钱包', 'Daily wallet') },
      { label: '交易日期', value: draft.date },
      { label: '分类', value: draft.category },
      { label: '备注', value: draft.note },
    ],
  };
  await db.query(
    "INSERT INTO finance_turns(id,conversation_id,question,answer,status,artifacts,model) VALUES($1,$2,$3,$4,'complete',$5,'demo fixture')",
    [
      randomUUID(),
      conversation,
      label(
        '帮我记牛奶与蔬菜，优惠5元，配送3元，实付55.80元。',
        'Prepare milk and vegetables: $5 discount, $3 delivery, $55.80 paid.',
      ),
      label(
        '这是演示对话。请核对下面的草稿，确认后才会入账。',
        'This is a demonstration conversation. Review the draft below; it is saved only after confirmation.',
      ),
      JSON.stringify({ charts: [], tools: [], drafts: [], actions: [action], analysisBooks: [book] }),
    ],
  );
  // Sessions store only the SHA-256 digest of the cookie value (migration 0002).
  await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '3 hours')", [
    createHash('sha256').update(token).digest('hex'),
    user,
  ]);
  if (process.env.FUNDS_AUDIT_ONLY || process.env.ANALYSIS_AUDIT_ONLY) {
    const other = randomUUID();
    await db.query("INSERT INTO accounts(id,name,type,opening,owner_id) VALUES($1,$2,'wechat',100000,$3)", [
      other,
      label('另一位成员的钱包', 'Other member wallet'),
      sam,
    ]);
    for (const [sender, recipient, source, target, amount] of [
      [user, sam, wallets[0], other, 14000],
      [sam, user, other, wallets[0], 5700],
    ])
      await db.query(
        "INSERT INTO family_movements(id,family_id,sender_id,recipient_id,source_id,target_id,kind,amount,date,status) VALUES($1,$2,$3,$4,$5,$6,'transfer',$7,$8,'confirmed')",
        [randomUUID(), family, sender, recipient, source, target, amount, month + '-04'],
      );
    await db.query(
      "INSERT INTO transactions(id,book_id,account_id,target_id,kind,amount,date,title,created_by) VALUES($1,$2,$3,$4,'transfer',10000,$5,$6,$7)",
      [
        randomUUID(),
        book,
        wallets[0],
        wallets[1],
        month + '-04',
        label('自有账户互转', 'Between my wallets'),
        user,
      ],
    );
    await db.query('UPDATE transactions SET event_id=id WHERE id=$1', [transactions[0]]);
    await db.query(
      'INSERT INTO transactions(id,book_id,account_id,kind,amount,date,title,created_by,event_id) SELECT $1,$2,account_id,kind,amount,date,title,created_by,event_id FROM transactions WHERE id=$3',
      [randomUUID(), privateBook, transactions[0]],
    );
  }
  if (process.env.ANALYSIS_AUDIT_ONLY) {
    const server = randomUUID();
    await db.query(
      "INSERT INTO transactions(id,event_id,book_id,account_id,kind,amount,date,title,category,created_by) VALUES($1,$1,$2,$3,'expense',60000,$4,$5,$6,$7)",
      [
        server,
        privateBook,
        wallets[1],
        month + '-01',
        label('三年服务器', 'Three-year server'),
        label('会员订阅', 'Subscriptions'),
        user,
      ],
    );
    await db.query(
      "INSERT INTO expense_allocations(transaction_id,start_month,months,start_date,period_unit,period_count) VALUES($1,$2,36,$2,'month',36)",
      [server, month + '-01'],
    );
  }
  return { token, book, privateBook, conversation };
}
