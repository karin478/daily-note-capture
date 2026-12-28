import coast from './canvas-coast.svg';
import quest from './canvas-quest.svg';
import paris from './canvas-paris.svg';
import book from './canvas-book.svg';

// Optional example only. Native documents hold all content and relationships.
// A missing presentation key only drops Panel's decorative illustrations.
export const subjects = [
  { key: 'ideas', icon: 'lightbulb', color: 'amber' },
  { key: 'outdoors', icon: 'layout-dashboard', color: 'green' },
  { key: 'games', icon: 'gamepad-2', color: 'rose', cover: quest },
  { key: 'books', icon: 'book-open', color: 'blue', cover: book },
  { key: 'paris', icon: 'plane', color: 'violet', cover: paris },
  { key: 'coast', icon: 'mountain', color: 'green', cover: coast },
  { key: 'ticket', icon: 'ticket', color: '#e98952' },
  { key: 'checklist', icon: 'check-check', color: 'violet' },
  { key: 'routes', icon: 'layout-dashboard', color: 'violet' },
];

export async function exampleCanvas(request, uid) {
  function ref(file, panelStyle, color, [x, y, width, height]) {
    return { id: uid(), type: 'file', file, x, y, width, height, panelStyle, color };
  }
  function connect(from, to, color, fromSide = 'right', toSide = 'left', label) {
    return {
      id: uid(),
      fromNode: from.id,
      toNode: to.id,
      fromSide,
      toSide,
      color,
      ...(label ? { label } : {}),
    };
  }
  async function topic(name, body, style, color, bounds, done = false) {
    const created = await request({ op: 'noteCreate', name, topic: true, createId: uid(), body, done });
    return ref(created.path, style, color, bounds);
  }
  const walk = await topic(
    '沿着海崖散步',
    '从草坡下到海边，沿着小径走到灯塔。',
    'coast',
    '4',
    [0, 30, 316, 282]
  );
  const pack = await topic(
    '出发前',
    '- [x] 准备雨衣和水\n- [ ] 确认最后一班车',
    'checklist',
    '6',
    [435, 118, 316, 207]
  );
  const route = await request({
    op: 'create',
    name: '徒步路线',
    doc: { nodes: [walk, pack], edges: [connect(walk, pack, '4')] },
  });
  await request({ op: 'boardStatus', path: route.path, expected: false, done: true });
  const routeCard = ref(route.path, 'routes', '6', [424, 0, 316, 247]);
  const beach = await topic('海边散步', '趁天亮出门，在灯塔下吃午餐。', 'coast', '4', [0, 68, 316, 284]);
  const market = await topic(
    '周末市集',
    '- [x] 买一束花\n- [x] 找到上次的面包摊',
    'ticket',
    '3',
    [424, 338, 316, 207],
    true
  );
  const trip = await request({
    op: 'create',
    name: '出去玩',
    doc: {
      nodes: [beach, routeCard, market],
      edges: [connect(beach, routeCard, '4'), connect(beach, market, '3')],
    },
  });
  const sub = ref(trip.path, 'outdoors', '4', [826, 343, 286, 257]);
  const france = await topic(
    '去巴黎',
    '留一天沿塞纳河散步。\n- [x] 确认往返车票\n- [ ] 预约奥赛博物馆',
    'paris',
    '6',
    [372, 46, 366, 371]
  );
  const ideas = await topic(
    '思考',
    '> 离开熟悉的环境，会更容易想清楚问题吗？\n\n每天留一段不看手机的时间。',
    'ideas',
    '3',
    [0, 9, 288, 202]
  );
  const read = await topic(
    '看书',
    '**瓦尔登湖**\n\n把生活过得简单一点。旅行时，试着只带一本书。',
    'books',
    '5',
    [826, 0, 286, 242],
    true
  );
  const days = Array.from({ length: 16 }, (_, i) => '- [' + (i < 6 ? 'x' : ' ') + '] 第 ' + (i + 1) + ' 天');
  const plan = await topic(
    '游戏计划',
    ['每天一小时，通关后写下感受。', '', ...days].join('\n'),
    'games',
    '1',
    [-14, 326, 316, 286]
  );
  const tickets = await topic(
    '车票预订',
    '往返车票已存入钱包。',
    'ticket',
    '2',
    [391, 500, 328, 150],
    true
  );
  return {
    nodes: [france, ideas, read, plan, sub, tickets],
    edges: [
      connect(ideas, france, '3', 'right', 'left', '出发'),
      connect(ideas, plan, '3', 'bottom', 'top'),
      connect(read, france, '5', 'left', 'right', '随行'),
      connect(france, tickets, '2', 'bottom', 'top'),
      connect(france, sub, '4'),
    ],
  };
}
