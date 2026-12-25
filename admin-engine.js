// admin-engine.js
// 月安自研编排系统 · 后台计算模块

export function fmtLabel(f){ return f === 'swiss_single' ? '瑞士+前4单败' : '瑞士轮'; }
export function ruleLabel(r){ return r === 'anti' ? '反黑白棋' : '黑白棋'; }

export function getTotalPoints(pointsHistory, id){
  const hist = pointsHistory[id] || [];
  return hist.reduce((s,v)=>s+(v||0),0);
}
export function getTotalGamePoints(gamePointsHistory, id){
  const hist = gamePointsHistory[id] || [];
  return hist.reduce((s,v)=>s+(v||0),0);
}

// 小分排序：反黑白棋升序（少者靠前）；黑白棋降序（大者靠前）
export function compareByGamePoints(a, b, rule){
  if(a.gamePoints === b.gamePoints) return 0;
  if(rule === 'anti') return a.gamePoints - b.gamePoints;
  return b.gamePoints - a.gamePoints;
}

export function createInitialState(){
  return {
    PLAYERS: [],
    TOTAL_ROUNDS: 3,
    currentRound: 1,
    rounds: [],
    pointsHistory: {},
    gamePointsHistory: {},
    opponents: {},
    tournamentStarted: false,
    playoffStage: 'none',
    playoffData: { semis: [], final: null, third: null, champion: null, thirdPlace: null },
    playoffEnabled: false,
    tiebreakDecisions: {},
    colorChoices: {},
    format: 'swiss',
    rule: 'anti',
    currentTournament: null,
    allTournaments: [],
    currentUser: null,
    SCORE_SUM: 64,
    BYE_GAME_POINTS: 31
  };
}

export function generatePairingsForRound(state, roundNum){
  const { PLAYERS, rounds, opponents, rule } = state;
  const scored = PLAYERS.map(p => ({
    id: p.id, account: p.account, name: p.name,
    points: getTotalPoints(state.pointsHistory, p.id),
    gamePoints: getTotalGamePoints(state.gamePointsHistory, p.id)
  }));

  scored.sort((a,b) => {
    if(b.points !== a.points) return b.points - a.points;
    const gpCmp = compareByGamePoints(a, b, rule);
    if(gpCmp !== 0) return gpCmp;
    return a.account.localeCompare(b.account);
  });

  let byeId = null;
  let available = [...scored];

  if(available.length % 2 === 1){
    if(roundNum === 1){
      const ri = Math.floor(Math.random() * available.length);
      byeId = available[ri].id;
      available.splice(ri, 1);
    } else {
      const hadBye = new Set();
      rounds.forEach(r => { if(r.bye) hadBye.add(r.bye); });
      for(let i = available.length - 1; i >= 0; i--){
        if(!hadBye.has(available[i].id)){
          byeId = available[i].id;
          available.splice(i, 1);
          break;
        }
      }
      if(byeId === null && available.length > 0){
        byeId = available[available.length - 1].id;
        available.pop();
      }
    }
  }

  const allowed = new Map();
  available.forEach(p => {
    const set = new Set();
    available.forEach(q => {
      if(q.id !== p.id && !opponents[p.id].has(q.id)) set.add(q.id);
    });
    allowed.set(p.id, set);
  });

  const ids = available.map(p => p.id);
  function findMatching(remaining){
    if(remaining.length === 0) return [];
    if(remaining.length % 2 !== 0) return null;
    const first = remaining[0];
    const candidates = remaining.slice(1).filter(id => allowed.get(first).has(id));
    for(const opp of candidates){
      const next = remaining.filter(id => id !== first && id !== opp);
      const sub = findMatching(next);
      if(sub !== null) return [[first, opp], ...sub];
    }
    return null;
  }

  let raw = findMatching(ids);
  if(raw === null){
    raw = [];
    for(let i = 0; i < ids.length; i += 2){
      if(i + 1 < ids.length) raw.push([ids[i], ids[i+1]]);
    }
  }

  const finalPairings = raw.map(([id1, id2]) => Math.random() < 0.5 ? [id1, id2] : [id2, id1]);
  return { pairings: finalPairings, bye: byeId };
}

export function generateRound(state, roundNum){
  if(state.rounds.some(r => r.round === roundNum)) return;
  const { pairings, bye } = generatePairingsForRound(state, roundNum);
  state.rounds.push({ round: roundNum, pairings, bye, completed: false, scores: {} });
  state.rounds.sort((a,b) => a.round - b.round);

  state.PLAYERS.forEach(p => {
    while(state.pointsHistory[p.id].length < roundNum - 1){
      state.pointsHistory[p.id].push(0);
      state.gamePointsHistory[p.id].push(0);
    }
    if(state.pointsHistory[p.id].length === roundNum - 1){
      state.pointsHistory[p.id].push(0);
      state.gamePointsHistory[p.id].push(0);
    }
  });
}

export function recalcRoundPoints(state, roundData){
  const { PLAYERS, rule } = state;
  const rn = roundData.round;

  PLAYERS.forEach(p => {
    while(state.pointsHistory[p.id].length < rn){
      state.pointsHistory[p.id].push(0);
      state.gamePointsHistory[p.id].push(0);
    }
    state.pointsHistory[p.id][rn-1] = 0;
    state.gamePointsHistory[p.id][rn-1] = 0;
  });

  roundData.pairings.forEach(([blackId, whiteId], idx) => {
    const score = roundData.scores[idx];
    if(!score) return;
    let b = parseFloat(score[0]);
    let w = parseFloat(score[1]);
    if(isNaN(b)) b = 0;
    if(isNaN(w)) w = 0;

    state.gamePointsHistory[blackId][rn-1] = b;
    state.gamePointsHistory[whiteId][rn-1] = w;

    if(rule === 'anti'){
      if(b < w){ state.pointsHistory[blackId][rn-1]=1; state.pointsHistory[whiteId][rn-1]=0; }
      else if(w < b){ state.pointsHistory[blackId][rn-1]=0; state.pointsHistory[whiteId][rn-1]=1; }
      else { state.pointsHistory[blackId][rn-1]=0.5; state.pointsHistory[whiteId][rn-1]=0.5; }
    } else {
      if(b > w){ state.pointsHistory[blackId][rn-1]=1; state.pointsHistory[whiteId][rn-1]=0; }
      else if(w > b){ state.pointsHistory[blackId][rn-1]=0; state.pointsHistory[whiteId][rn-1]=1; }
      else { state.pointsHistory[blackId][rn-1]=0.5; state.pointsHistory[whiteId][rn-1]=0.5; }
    }
  });

  if(roundData.bye){
    state.pointsHistory[roundData.bye][rn-1] = 1;
    state.gamePointsHistory[roundData.bye][rn-1] = state.BYE_GAME_POINTS;
  }
}

export function headToHead(state, playerA, playerB){
  const { rounds, rule } = state;
  for(const rd of rounds){
    if(!rd.completed) continue;
    for(const [blackId, whiteId] of rd.pairings){
      if((blackId === playerA && whiteId === playerB) || (blackId === playerB && whiteId === playerA)){
        const idx = rd.pairings.findIndex(p => (p[0] === blackId && p[1] === whiteId));
        const score = rd.scores[idx];
        if(!score) continue;
        let bs = parseFloat(score[0]);
        let ws = parseFloat(score[1]);
        if(isNaN(bs)) bs = 0;
        if(isNaN(ws)) ws = 0;
        let winnerId = null;
        if(rule === 'anti'){
          if(bs < ws) winnerId = blackId;
          else if(ws < bs) winnerId = whiteId;
        } else {
          if(bs > ws) winnerId = blackId;
          else if(ws > bs) winnerId = whiteId;
        }
        if(winnerId === playerA) return 1;
        if(winnerId === playerB) return -1;
        return 0;
      }
    }
  }
  return 0;
}

export function getSwissRanking(state){
  const { PLAYERS, rule, tiebreakDecisions } = state;
  const pp = PLAYERS.map(p => ({
    ...p,
    points: getTotalPoints(state.pointsHistory, p.id),
    gamePoints: getTotalGamePoints(state.gamePointsHistory, p.id)
  }));

  pp.sort((a,b) => {
    if(b.points !== a.points) return b.points - a.points;
    const gpCmp = compareByGamePoints(a, b, rule);
    if(gpCmp !== 0) return gpCmp;
    return a.account.localeCompare(b.account);
  });

  let i = 0;
  while(i < pp.length){
    let j = i;
    while(j < pp.length && pp[j].points === pp[i].points && pp[j].gamePoints === pp[i].gamePoints) j++;
    if(j - i > 1){
      const group = pp.slice(i, j);
      const key = group.map(p => p.id).sort().join('|') + '|' + group[0].points + '|' + group[0].gamePoints;
      let sorted = [...group];

      sorted.sort((a,b) => {
        const h2h = headToHead(state, a.id, b.id);
        if(h2h !== 0) return -h2h;
        return a.account.localeCompare(b.account);
      });

      let needDecision = false;
      for(let k = 0; k < sorted.length - 1; k++){
        if(headToHead(state, sorted[k].id, sorted[k+1].id) === 0){ needDecision = true; break; }
      }

      if(needDecision && tiebreakDecisions[key]){
        const order = tiebreakDecisions[key];
        sorted.sort((a,b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          if(ia === -1) return 1;
          if(ib === -1) return -1;
          return ia - ib;
        });
        sorted.forEach(p => p.tiebreak = '裁判加赛');
      } else if(needDecision){
        sorted.forEach(p => p.tiebreak = '待加赛');
      } else {
        sorted.forEach(p => p.tiebreak = '直胜');
      }

      pp.splice(i, j - i, ...sorted);
    }
    i = j;
  }

  return pp;
}

export function getSwissRankOf(state, playerId){
  const ranked = getSwissRanking(state);
  const idx = ranked.findIndex(p => p.id === playerId);
  return idx === -1 ? 999 : idx + 1;
}

export function decideWinnerByScoreOrRank(state, s1, s2, blackId, whiteId){
  const { rule } = state;
  if(rule === 'anti'){
    if(s1 < s2) return blackId;
    if(s2 < s1) return whiteId;
  } else {
    if(s1 > s2) return blackId;
    if(s2 > s1) return whiteId;
  }
  const rb = getSwissRankOf(state, blackId);
  const rw = getSwissRankOf(state, whiteId);
  return rb <= rw ? blackId : whiteId;
}

export function getFinalRanking(state){
  const swissRanked = getSwissRanking(state);
  const { playoffEnabled, playoffStage, playoffData } = state;

  if(!playoffEnabled || playoffStage !== 'done'){
    return swissRanked.map((p, idx) => ({
      ...p, swissRank: idx + 1, finalRank: idx + 1, playoffInfo: '\\'
    }));
  }

  const champ = playoffData.champion;
  const runner = playoffData.final ? (playoffData.final.winner === playoffData.final.p1 ? playoffData.final.p2 : playoffData.final.p1) : null;
  const third = playoffData.thirdPlace;
  const fourth = playoffData.third ? (playoffData.third.winner === playoffData.third.p1 ? playoffData.third.p2 : playoffData.third.p1) : null;

  const map = new Map();
  if(champ) map.set(champ, { finalRank: 1, playoffInfo: '🏆 冠军' });
  if(runner) map.set(runner, { finalRank: 2, playoffInfo: '🥈 亚军' });
  if(third) map.set(third, { finalRank: 3, playoffInfo: '🥉 季军' });
  if(fourth) map.set(fourth, { finalRank: 4, playoffInfo: '第4名（殿军）' });

  const others = swissRanked.filter(p => !map.has(p.id));
  others.forEach((p, idx) => { map.set(p.id, { finalRank: 5 + idx, playoffInfo: '\\' }); });

  return swissRanked.map((p, idx) => ({
    ...p,
    swissRank: idx + 1,
    finalRank: map.get(p.id)?.finalRank || (idx + 1),
    playoffInfo: map.get(p.id)?.playoffInfo || '\\'
  })).sort((a,b) => a.finalRank - b.finalRank);
}

export function getPendingTiebreakGroups(state){
  const { PLAYERS, rule } = state;
  const pp = PLAYERS.map(p => ({
    ...p,
    points: getTotalPoints(state.pointsHistory, p.id),
    gamePoints: getTotalGamePoints(state.gamePointsHistory, p.id)
  }));

  pp.sort((a,b) => {
    if(b.points !== a.points) return b.points - a.points;
    const gpCmp = compareByGamePoints(a, b, rule);
    if(gpCmp !== 0) return gpCmp;
    return a.account.localeCompare(b.account);
  });

  const groups = [];
  let i = 0;
  while(i < pp.length){
    let j = i;
    while(j < pp.length && pp[j].points === pp[i].points && pp[j].gamePoints === pp[i].gamePoints) j++;
    if(j - i > 1){
      const group = pp.slice(i, j);
      const sorted = [...group].sort((a,b) => {
        const h2h = headToHead(state, a.id, b.id);
        if(h2h !== 0) return -h2h;
        return a.account.localeCompare(b.account);
      });
      let need = false;
      for(let k = 0; k < sorted.length - 1; k++){
        if(headToHead(state, sorted[k].id, sorted[k+1].id) === 0){ need = true; break; }
      }
      if(need){
        const key = group.map(p => p.id).sort().join('|') + '|' + group[0].points + '|' + group[0].gamePoints;
        groups.push({
          key,
          points: group[0].points,
          gamePoints: group[0].gamePoints,
          players: group.map(p => ({ id:p.id, name:p.name, account:p.account }))
        });
      }
    }
    i = j;
  }
  return groups;
}
