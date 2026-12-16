/* EXPATS F.C. TEAM MANAGER — v1.57
 * Frontend statico GitHub Pages + Google Sheets API (edit via OAuth) + GViz JSONP (pubblico).
 * Il controllo delle modifiche dipende dai permessi Google Drive sul foglio.
 */
(() => {
  'use strict';
  const CFG = window.EXPATS_CONFIG;
  const SHEETS = ['Giocatori','Stagioni','Partite','Distinte','Pregresso','Tesseramenti','Ruoli','Stati','CampionatoClassifica','CampionatoPartite','CampionatoWidget','Formazioni','FormazioniPartite','EventiGol','IdoneitaRosa','FormazioniArchivio'];
  const VERSION='v1.57';
  const FORMATION_SHEETS=new Set(['Formazioni','FormazioniPartite','FormazioniArchivio']);
  const PUBLIC_SHEETS=SHEETS.filter(s=>!FORMATION_SHEETS.has(s));
  const defaultCallable=label=>!/infortun|assen|ritirat|squalificat|sospes|cert.*med.*(?:scadut|mancant)|non.*tesserat|non.*verificat/i.test(String(label||'').normalize('NFD').replace(/[\u0300-\u036f]/g,''));
  const currentEligibilitySeason=sid=>{const season=state.data.seasons.find(s=>s.id===sid);return !!season && (!season.end||padDate(season.end)>=athleteToday());};
  const state = {
    data: structuredClone(window.EXPATS_DEMO),
    source: 'demo', view: 'league', seasonId: '', rankingsAll: false, rosterScope: 'season',
    sort: {key:'number',dir:1}, search:'', filter:'TUTTI', leagueTab:'calendario',
    token: '', tokenExpiresAt:0, authPending:false, accountEmail:'', sheetIds: {}, schemaReady:false, busy: false, inlineSaving:false, lastError: '', formationDraft:null, formationMatchId:'', formationRecordId:'', formationNew:false, formationPickerSlot:null, formationRotation:{half:25,interval:10,maxChanges:3}, athleteRecords:[],athleteError:'',athleteReady:false, analyticsRows:null,analyticsError:'',analyticsDays:30,analyticsLoading:false, finance:null,financeReady:false,financeError:'',financeLoading:false,financeTab:'movimenti', financeSort:{key:'name',dir:1}, financeDetailSort:{key:'name',dir:1}, formationReady:false,formationError:'', lastSync:'',publicWarnings:[]
  };
  const $ = (sel, root=document) => root.querySelector(sel);
  const el = (name, attrs={}) => Object.assign(document.createElement(name), attrs);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const num = v => { const n=Number(v); return Number.isFinite(n) ? n : 0; };
  const positiveInt = v => Math.max(0, Math.trunc(num(v)));
  const one = v => v === true || v === 1 || v === '1' || String(v).toLowerCase()==='true';
  const name = p => `${p.firstName} ${p.lastName}`.trim();
  const defaultSeason = () => state.data.seasons.find(s=>/2026\s*\/\s*(?:27|2027)/i.test(s.name)) || state.data.seasons[0];
  const activeSeason = () => state.data.seasons.find(s=>s.id===state.seasonId) || defaultSeason();
  const seasonEvidence = (playerId,seasonId) => state.data.baseline.some(b=>b.playerId===playerId && b.seasonId===seasonId && ['called','played','assists','yellow','red'].some(k=>positiveInt(b[k])>0) || b.playerId===playerId && b.seasonId===seasonId && (num(b.goals)!==0||positiveInt(b.goalsFor)>0||positiveInt(b.goalsConceded)>0)) || state.data.lineups.some(l=>l.playerId===playerId && (l.called||l.played||l.goals||l.goalsFor||l.goalsConceded||l.assists||l.yellow||l.red) && state.data.matches.some(m=>m.id===l.matchId&&m.seasonId===seasonId));
  // Un tesseramento esplicito, anche se 0, prevale su statistiche pregresse.
  // Rimuovere dalla rosa non cancella mai una distinta o un risultato.
  const isMember = (playerId,seasonId) => {
    const record=state.data.memberships.find(r=>r.playerId===playerId&&r.seasonId===seasonId);
    return record ? record.inRoster : seasonEvidence(playerId,seasonId);
  };
  const seasonYear=s=>{
    const year=/(?:^|\D)((?:19|20)\d{2})\s*\//.exec(s.name||'');
    if(year)return Number(year[1]);
    return /^\d{4}-/.test(s.start||'')?Number(s.start.slice(0,4)):9999;
  };
  const orderedSeasons=()=>[...state.data.seasons].sort((a,b)=>seasonYear(a)-seasonYear(b)||String(a.start).localeCompare(String(b.start))||String(a.name).localeCompare(String(b.name),'it'));
  const isAfterFirstSeason=sid=>orderedSeasons().findIndex(s=>s.id===sid)>0;
  // Conta solamente le stagioni fino a quella selezionata, non quelle future.
  const seasonsPlayed=(playerId,throughSeasonId=state.seasonId)=>{
    const ordered=orderedSeasons();const index=ordered.findIndex(s=>s.id===throughSeasonId);
    return ordered.slice(0,index>=0?index+1:ordered.length).filter(s=>isMember(playerId,s.id)).length;
  };
  // Identità unica in Giocatori; numero maglia, ruolo e stato cambiano per stagione.
  // D:E:F del tesseramento sono gli unici valori usati dopo la migrazione.
  const registration = (playerId,seasonId) => state.data.memberships.find(r=>r.playerId===playerId&&r.seasonId===seasonId);
  function seasonPlayer(p,seasonId) {
    if(!p)return null;
    const r=registration(p.id,seasonId);
    if(r)return {...p,number:r.number ?? p.number,keeperNumber:r.keeperNumber ?? null,role:r.role ?? p.role,status:r.status ?? p.status};
    // Nuova stagione non implica automaticamente maglia, ruolo o stato dell'anno prima.
    if(seasonEvidence(p.id,seasonId))return {...p}; // fallback per vecchie righe non migrate
    return {...p,number:0,keeperNumber:null,role:'',status:'ATTIVO'};
  }
  const playersInSeason = seasonId => state.data.players.filter(p=>isMember(p.id,seasonId)).map(p=>seasonPlayer(p,seasonId));
  const keeperInSeason = (playerId,seasonId) => isKeeper(seasonPlayer(state.data.players.find(p=>p.id===playerId),seasonId));
  const registrationValues=(seasonId,playerId,inRoster,number,role,status,keeperNumber=null)=>[seasonId,playerId,inRoster?1:0,number,role,status,keeperNumber==null?'':keeperNumber];
  // Esponiamo al pubblico SOLO lo stato risultante, MAI la scadenza medica.
  const automaticStatus = (playerId,seasonId) => {
    const entry=(state.data.eligibility||[]).find(r=>r.seasonId===seasonId&&r.playerId===playerId);
    if(entry?.status && state.data.states.some(x=>x.id===entry.status))return entry.status;
    if(!entry && currentEligibilitySeason(seasonId))return athleteStatusId('unverified');
    return '';
  };
  const effectiveStatus = (p,seasonId=state.seasonId) => automaticStatus(p.id,seasonId)||p.status;
  const statusForDisplay = (p,seasonId=state.seasonId) => {
    const automatic=automaticStatus(p.id,seasonId);
    return automatic ? `<span class="athlete-auto-state" title="Stato assegnato automaticamente da Dati Atleti">${statusBadge(automatic)}<small>Automatico</small></span>` : (editor()?dropdown('status',p.status,p.id):statusBadge(p.status));
  };
  const athleteToday=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});
  const athleteStatusId=kind=>{
    const normalize=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const entry=state.data.states.find(x=>kind==='medical'?/cert.*med.*scadut/.test(normalize(x.name)):kind==='missing'?x.id==='status-cert-missing-v141'||/cert.*med.*mancant/.test(normalize(x.name)):kind==='unverified'?x.id==='status-unverified-v141'||/non.*verificat/.test(normalize(x.name)):/non.*tesserat/.test(normalize(x.name)));
    return entry?.id||'';
  };
  const calculateAutomaticStatus = ({expiry,csi}) => {
    if(expiry && expiry<athleteToday())return athleteStatusId('medical');
    if(!csi)return athleteStatusId('csi');
    if(!expiry)return athleteStatusId('missing');
    return '';
  };

  const padDate = value => {
    if (typeof value === 'number' && value > 20000 && value < 80000)
      return new Date(Date.UTC(1899,11,30) + Math.round(value)*86400000).toISOString().slice(0,10);
    const text=String(value ?? '').trim();
    const italian=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
    if (italian) return `${italian[3]}-${italian[2].padStart(2,'0')}-${italian[1].padStart(2,'0')}`;
    const gv=/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})/.exec(text);
    if (gv) return `${gv[1]}-${String(Number(gv[2])+1).padStart(2,'0')}-${gv[3].padStart(2,'0')}`;
    return text.slice(0,10);
  };
  const localeDate = value => { if(!value) return 'Data non indicata'; const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(padDate(value)); return m?`${m[3]}/${m[2]}/${m[1]}`:String(value); };
  const uid = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,9)}`;
  const toast = (message, error=false) => { const root=$('#toast-root'); root.innerHTML=`<div class="toast ${error?'error':''}" role="status">${esc(message)}</div>`; setTimeout(()=>root.replaceChildren(),5500); };
  const safeError = error => String(error?.message||error||'Operazione non riuscita').slice(0,300);
  const editor = () => !!state.token && !!adminEmail() && state.accountEmail===adminEmail() && state.tokenExpiresAt>Date.now();
  // Solo l'account Google configurato può utilizzare la funzione Elimina.
  // NOTA: è un controllo di interfaccia; la sicurezza dei dati dipende anche dai
  // permessi di modifica del Google Sheet. Non condividerlo con altri editor.
  const adminEmail=()=>String(CFG.adminEmail||'').trim().toLowerCase();
  const canDeleteMatch=()=>editor() && !!adminEmail() && state.accountEmail===adminEmail();
  // La pagina Formazione e la scrittura sono riservate all'account amministratore.
  const canManageFormation=()=>canDeleteMatch();
  async function verifyGoogleIdentity() {
    if (!state.token) throw new Error('Accedi con Google per eliminare una partita.');
    const result=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{
      headers:{Authorization:`Bearer ${state.token}`}
    });
    if (!result.ok) {if(result.status===401){clearPrivateSession();render();}throw new Error('Impossibile verificare il tuo account Google. Esci e accedi nuovamente.');}
    const user=await result.json();
    if(!user.email || user.email_verified===false)throw new Error('Indirizzo Google non verificato.');
    return String(user.email).trim().toLowerCase();
  }
  async function requireMatchAdmin() {
    if(!adminEmail())throw new Error('Configura adminEmail nel tuo config.js per abilitare la cancellazione.');
    const email=await verifyGoogleIdentity();
    state.accountEmail=email;
    if(email!==adminEmail())throw new Error('Solo l’account amministratore configurato può eliminare partite.');
    if(!state.schemaReady)throw new Error('Il database Google Sheets non è pronto.');
  }
  // Calendario: dalla partita più vecchia alla più recente, a parità di data ordine stabile.
  const seasonMatches = id => state.data.matches.filter(m=>m.seasonId===id).sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.id).localeCompare(String(b.id)));
  // La posizione dell'Expats F.C. e dei punteggi segue sempre Casa vs Trasferta.
  const fixture = m => ({home:m.venue==='T'?m.opponent:'Expats F.C.',away:m.venue==='T'?'Expats F.C.':m.opponent,
    homeGoals:m.venue==='T'?m.goalsAgainst:m.goalsFor,awayGoals:m.venue==='T'?m.goalsFor:m.goalsAgainst});
  const isUnavailable = (p,seasonId=state.seasonId) => {
    const visibleStatus=effectiveStatus(p,seasonId);
    const label=`${visibleStatus||''} ${statusText(visibleStatus)}`.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it');
    const entry=state.data.states.find(x=>x.id===visibleStatus);
    if(['medical','csi','missing','unverified'].some(k=>athleteStatusId(k)&&athleteStatusId(k)===visibleStatus))return true;
    return entry?.callable!=null ? !entry.callable : !defaultCallable(label);
  };
  // Evidenzia solo la nostra squadra, anche quando il CSV usa 'Expats'
  // anziché 'Expats F.C.'. Evitiamo falsi positivi su altri nomi.
  const isExpatsTeam = team => /^expats(?:\s*f\.?\s*c\.?)?$/i.test(String(team ?? '').trim().replace(/\s+/g,' '));
  const isExpatsFixture = (home,away) => isExpatsTeam(home) || isExpatsTeam(away);
  const matchResult = m => m.goalsFor>m.goalsAgainst?'W':m.goalsFor<m.goalsAgainst?'L':'D';
  const resultLabel = r => ({W:'Vittoria',D:'Pareggio',L:'Sconfitta'})[r] || '';
  const legacyStates=[{id:'ATTIVO',name:'Attivo',color:'#35c986',active:true},{id:'INFORTUNATO',name:'Infortunato',color:'#f2b84e',active:true},{id:'RITIRATO',name:'Ritirato',color:'#8898ad',active:true}];
  const rolePalette=['#ffc15a','#68b6ec','#488fd7','#4986c1','#30acaa','#987ceb','#8a91ca','#b77ad4','#e28c69','#e66f8c','#789cb1'];
  const legacyRoles=['Portiere','Difensore','Centrale','Terzino','Esterno','Centrocampista','Mediano','Trequartista','Attaccante','Punta','Jolly'].map((name,i)=>({id:'r_'+i,name,type:i===0?'PORTIERE':'MOVIMENTO',color:rolePalette[i],active:true}));
  // Ruoli stagionali: singolo nome legacy oppure array JSON per più ruoli.
  // Il valore rimane nella colonna E di Tesseramenti: nessuna migrazione dello schema.
  const rolesOf=value=>{
    let items=Array.isArray(value)?value:null;
    if(!items){const raw=String(value??'').trim();if(!raw)return [];
      if(raw.startsWith('[')){try{const parsed=JSON.parse(raw);if(Array.isArray(parsed))items=parsed;}catch(_){/* valore singolo preesistente */}}
      if(!items)items=[raw];
    }
    return [...new Set(items.map(x=>String(x??'').trim()).filter(Boolean))];
  };
  const rolesValue=value=>{const roles=rolesOf(value);return roles.length<2?(roles[0]||''):JSON.stringify(roles);};
  const rolesText=value=>rolesOf(value).join(', ')||'Nessun ruolo';
  const includesRole=(value,name)=>rolesOf(value).includes(name);
  const isKeeperRole=value=>rolesOf(value).some(n=>{const r=state.data.roles.find(r=>r.name===n);return r?r.type==='PORTIERE':n==='Portiere';});
  const availableRoles=()=>state.data.roles.filter(r=>r.active);
  const availableStates=()=>state.data.states.filter(r=>r.active);
  const isKeeper=p=>!!p&&isKeeperRole(p.role);
  const statusInfo=id=>state.data.states.find(x=>x.id===id)||legacyStates.find(x=>x.id===id)||{name:id,color:'#8898ad'};
  const statusText=s=>statusInfo(s).name;
  const safeColor=c=>/^#[0-9a-f]{6}$/i.test(String(c))?c:'#8898ad';
  const readableText=hex=>{const a=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));return a[0]*.2126+a[1]*.7152+a[2]*.0722>145?'#102339':'#ffffff';};
  const statusBadge=s=>{const c=safeColor(statusInfo(s).color);return `<span class="chip status-pill" style="background:${c};color:${readableText(c)}">${esc(statusText(s))}</span>`;};
  const roleColor=role=>safeColor(state.data.roles.find(x=>x.name===role)?.color||'#488fcf');
  const roleBadge=role=>{
    const roles=rolesOf(role);
    if(!roles.length)return '<span class="chip">—</span>';
    return roles.map(r=>{const c=roleColor(r);return `<span class="chip role-pill" style="background:${c};color:${readableText(c)}">${esc(r)}</span>`;}).join('');
  };
  const roleCell=(role,playerId)=>`<div class="roles-cell-inner" title="${esc(rolesText(role))}"><div class="role-badge-strip" aria-label="Ruoli: ${esc(rolesText(role))}">${roleBadge(role)}${editor()?`<button type="button" class="role-editor-button" data-action="edit-player-roles" data-id="${esc(playerId)}" aria-label="Modifica ruoli di ${esc(state.data.players.find(p=>p.id===playerId)?.firstName||'giocatore')}" title="Aggiungi o rimuovi ruoli">✎</button>`:''}</div></div>`;
  const dropdown=(kind,selected,id)=>{
    const rows=kind==='role'?availableRoles():availableStates();
    const items=kind==='role'?rows.map(r=>({key:r.name,label:r.name})):rows.map(r=>({key:r.id,label:r.name}));
    if(selected && !items.some(o=>o.key===selected))items.push({key:selected,label:kind==='role'?selected:statusText(selected)});
    const c=selected?(kind==='status'?safeColor(statusInfo(selected).color):roleColor(selected)):null;
    return `<select class="inline-select" ${c?`style="background:${c};color:${readableText(c)}"`:''} data-inline="${kind}" data-id="${esc(id)}" aria-label="Modifica ${kind==='role'?'ruolo':'stato'}" ><option value="" ${!selected?'selected':''}>—</option>${items.map(o=>`<option value="${esc(o.key)}" ${o.key===selected?'selected':''}>${esc(o.label)}</option>`).join('')}</select>`;
  };
  const keys = ['called','played','goals','assists','yellow','red'];
  const statLabels={called:'Convocazioni',played:'Presenze',goals:'Gol',assists:'Assist',yellow:'Gialli',red:'Rossi'};

  // Maglia larga; variante ARANCIONE per chi ricopre un ruolo di tipo PORTIERE
  // nella stagione selezionata. Il numero resta indipendente per tesseramento.
  const jersey = (number,large=false,keeper=false) => `<span class="shirt-wrap ${large?'shirt-large':''} ${keeper?'shirt-keeper':'shirt-outfield'}" aria-label="Maglia ${keeper?'portiere arancione':'azzurra'} numero ${esc(number)}"><svg class="shirt-svg" viewBox="0 0 100 80" aria-hidden="true"><path d="M32 7H68L79 18 94 25 86 44 76 40V73H24V40L14 44 6 25 21 18Z" fill="${keeper?'#ff9e38':'#61baf7'}" stroke="${keeper?'#ffcf91':'#bce9ff'}" stroke-width="2.5" stroke-linejoin="round"/><path d="M39 7Q50 20 61 7" stroke="${keeper?'#a84c07':'#2278b8'}" stroke-width="3.8" fill="none"/><path d="M25 41V69M75 41V69" stroke="${keeper?'#db6c16':'#2e8fcf'}" stroke-width="1.4" opacity=".5"/><path d="M22 19L13 29M78 19L87 29" stroke="${keeper?'#ffcc89':'#d5efff'}" stroke-width="2" opacity=".7"/></svg><span class="shirt-number">${esc(number)}</span></span>`;
  // Le colonne esplicite salvano gol segnati e subiti SEPARATAMENTE.
  // La colonna legacy Gol (con segno) serve soltanto per compatibilità CSV.
  const goalParts = record => {
    if(record && record.goalsFor!=null && record.goalsConceded!=null)
      return {scored:positiveInt(record.goalsFor),conceded:positiveInt(record.goalsConceded)};
    const signed=Math.trunc(num(record?.goals));
    return {scored:Math.max(0,signed),conceded:Math.max(0,-signed)};
  };
  // La rosa distingue sempre fatti e subiti per i giocatori che possono
  // coprire sia il ruolo portiere sia un ruolo di movimento. Il ruolo
  // occasionale indicato nella distinta prevale anche per lo storico.
  const hasOutfieldRole = value => rolesOf(value).some(role => {
    const definition=state.data.roles.find(item=>item.name===role);
    return definition ? definition.type!=='PORTIERE' : role!=='Portiere';
  });
  const splitSeasonGoals = (player, seasonId=state.seasonId) => {
    if (!hasOutfieldRole(player.role)) return false;
    if (isKeeperRole(player.role) || positiveInt(player.goalsConceded)>0) return true;
    const games=new Set(state.data.matches.filter(m=>m.seasonId===seasonId).map(m=>m.id));
    return state.data.lineups.some(l=>l.playerId===player.id && games.has(l.matchId) &&
      one(l.played) && l.matchRole==='PORTIERE');
  };
  // Doppio completo solo se nello stesso anno ha un ruolo di movimento e
  // almeno un ruolo PORTIERE, o se ha effettivamente giocato in porta.
  const playedKeeperInSeason = (id,sid) => {
    if(!id)return false;
    const ids=new Set(state.data.matches.filter(m=>m.seasonId===sid).map(m=>m.id));
    return state.data.lineups.some(l=>l.playerId===id && ids.has(l.matchId) && one(l.played) && (l.matchRole==='PORTIERE'||goalParts(l).conceded>0));
  };
  // v1.15: la doppia maglia dipende dalla presenza di almeno un ruolo
  // di movimento e uno da portiere, oppure da una presenza occasionale in porta.
  // Nel catalogo ruoli creato dall'utente possono esserci voci personalizzate
  // con tipo incongruente: i nomi calcistici riconoscibili offrono un fallback
  // per la VISUALIZZAZIONE senza modificare catalogo, gol o tesseramenti.
  const visualMovementRole = role => {
    const def=state.data.roles.find(x=>x.name===role);
    return def?.type==='MOVIMENTO' || /^(difensor|centrocamp|attacc|terzin|mediano|esterno|ala\b|punta\b|trequart|jolly\b|centrale\b)/i.test(role);
  };
  const dualKitNeeded = (role,playerId,seasonId) => {
    const assigned=rolesOf(role);
    const movement=assigned.some(visualMovementRole);
    const keeper=isKeeperRole(role) || assigned.some(n=>/^portiere\b/i.test(n)) || playedKeeperInSeason(playerId,seasonId);
    return movement && keeper;
  };
  const keeperKitNumber = p => p.keeperNumber==null ? p.number : p.keeperNumber;
  const kitForMatch = (p,keeper,seasonId=state.seasonId) => keeper && dualKitNeeded(p.role,p.id,seasonId) ? keeperKitNumber(p) : p.number;
  const playerJerseys = (p,large=false,seasonId=state.seasonId) => {
    if(!p)return '';
    if(dualKitNeeded(p.role,p.id,seasonId))
      return `<span class="shirt-pair ${large?'shirt-pair-large':''}" title="Maglia movimento ${esc(p.number)} · Maglia portiere ${esc(keeperKitNumber(p))}">${jersey(p.number,false,false)}${jersey(keeperKitNumber(p),false,true)}</span>`;
    return jersey(p.number,large,isKeeper(p));
  };
  const goalText = (record, forceSplit=false) => {
    const {scored,conceded}=goalParts(record);
    if(forceSplit)return `${scored} / ${conceded?`−${conceded}`:'0'}`;
    return scored&&conceded?`${scored} / −${conceded}`:conceded?`−${conceded}`:String(scored);
  };
  const rosterGoalText = (player,seasonId=state.seasonId)=>goalText(player,splitSeasonGoals(player,seasonId));
  const matchKeeper = (l,seasonId) => {
    if(l?.matchRole==='PORTIERE')return true;
    if(l?.matchRole==='MOVIMENTO')return false;
    const goals=goalParts(l);if(goals.conceded)return true;
    return keeperInSeason(l?.playerId,seasonId);
  };
  const lineupStat=(l,key,playerId)=>{
    if(key==='called'||key==='played')return one(l?.[key])?1:0;
    if(key==='goals'){
      const parts=goalParts(l);
      return parts.scored-parts.conceded;
    }
    return positiveInt(l?.[key]);
  };
  const seasonIsHistorical=(sid)=>{const s=state.data.seasons.find(s=>s.id===sid);return !!s && !!s.end && s.end < new Date().toISOString().slice(0,10);};

  const sheetRange = sheet => `'${sheet.replace(/'/g,"''")}'!A:Z`;
  function statsForSeason(seasonId) {
    const map = new Map(state.data.players.map(p => [p.id,{...seasonPlayer(p,seasonId),called:0,played:0,goals:0,goalsFor:0,goalsConceded:0,assists:0,yellow:0,red:0}]));
    for (const b of state.data.baseline) if (b.seasonId===seasonId && map.has(b.playerId)) {
      const s=map.get(b.playerId),parts=goalParts(b);
      s.goalsFor+=parts.scored;s.goalsConceded+=parts.conceded;
      for(const k of keys)if(k!=='goals')s[k]+=positiveInt(b[k]);
    }
    const validMatches=new Set(state.data.matches.filter(m=>m.seasonId===seasonId&&!m.noStats).map(m=>m.id));
    for(const lineup of state.data.lineups)if(validMatches.has(lineup.matchId)&&map.has(lineup.playerId)){
      const s=map.get(lineup.playerId),parts=goalParts(lineup);
      s.called+=one(lineup.called)?1:0;s.played+=one(lineup.played)?1:0;
      s.goalsFor+=parts.scored;s.goalsConceded+=parts.conceded;
      for(const k of ['assists','yellow','red'])s[k]+=positiveInt(lineup[k]);
    }
    for(const s of map.values())s.goals=s.goalsFor-s.goalsConceded;
    return [...map.values()];
  }

  // v1.42 — totalizza le statistiche già calcolate per ogni stagione.
  // Identità per nome e cognome (non per ID), ignorando maiuscole e spazi superflui.
  const allStatsNamePart=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('it');
  function statsForAllSeasons(){
    const groups=new Map();
    const totals=['called','played','goalsFor','goalsConceded','assists','yellow','red'];
    for(const season of orderedSeasons()){
      for(const p of statsForSeason(season.id)){
        if(!isMember(p.id,season.id)&&!totals.some(k=>num(p[k])!==0))continue;
        const first=allStatsNamePart(p.firstName),last=allStatsNamePart(p.lastName);
        const identity=first&&last?JSON.stringify([first,last]):JSON.stringify(['id',p.id]);
        let row=groups.get(identity);
        if(!row){
          row={...p,goals:0,seasonIds:new Set()};
          for(const k of totals)row[k]=0;
          groups.set(identity,row);
        }
        for(const k of totals)row[k]+=num(p[k]);
        row.goals=row.goalsFor-row.goalsConceded;
        row.seasonIds.add(season.id);
      }
    }
    return [...groups.values()].map(({seasonIds,...p})=>({...p,careerSeasons:seasonIds.size}));
  }
  const byKey = (items,key) => [...items].sort((a,b) => num(b[key])-num(a[key]) || name(a).localeCompare(name(b),'it'));
  function seasonTotals(id) {
    const st=statsForSeason(id);const matches=seasonMatches(id);
    return { players:playersInSeason(id).length, available:playersInSeason(id).filter(p=>!isUnavailable(p,id)).length, active:playersInSeason(id).filter(p=>effectiveStatus(p,id)==='ATTIVO').length,
      injured:playersInSeason(id).filter(p=>effectiveStatus(p,id)==='INFORTUNATO').length,
      called:st.reduce((t,p)=>t+p.called,0), played:st.reduce((t,p)=>t+p.played,0),
      goals:st.reduce((t,p)=>t+p.goalsFor,0),ownGoals:matches.reduce((t,m)=>t+positiveInt(m.ownGoalsFor),0),assists:st.reduce((t,p)=>t+p.assists,0),
      matches:matches.length,win:matches.filter(m=>matchResult(m)==='W').length,
      draw:matches.filter(m=>matchResult(m)==='D').length,loss:matches.filter(m=>matchResult(m)==='L').length,
      scored:st.reduce((t,p)=>t+p.goalsFor,0)+matches.reduce((t,m)=>t+positiveInt(m.ownGoalsFor),0),
      conceded:matches.reduce((t,m)=>t+positiveInt(m.goalsAgainst),0)};
  }
  const NAV = [
    ['dashboard','◈','Panoramica'],['players','♙','Rosa giocatori'],['athletes','🩺','Dati Atleti'],
    ['matches','⚽','Partite e risultati'],['rankings','▥','Statistiche'],['league','🏆','Campionato'],
    ['seasons','▦','Storico stagioni'],['finance','€','Spese società'],['formation','⚽','Formazione'],['analytics','▤','Statistiche accessi'],['settings','⚙','Configurazione']
  ];
  function renderNav() {
    $('#nav').innerHTML=NAV.filter(([id])=>id==='formation'||id==='athletes'||id==='analytics'||id==='finance'?canManageFormation():id==='settings'?editor():true).map(([id,ico,label])=>`<button class="nav-item ${state.view===id?'active':''}" data-nav="${id}"><span class="nav-icon">${ico}</span>${esc(label)}</button>`).join('');
    $('#current-label').textContent=NAV.find(x=>x[0]===state.view)?.[2] || 'Panoramica';
    $('#auth-btn').textContent=state.authPending?'Accesso in corso…':editor()?'Disconnetti Google':rememberedGoogle()?'Riconnetti Google':'Login';
    $('#auth-btn').disabled=state.authPending;
    $('#auth-btn').className=editor()?'btn btn-secondary':'btn btn-outline';
    $('#live-dot').className='online-indicator '+(state.source==='drive'?'connected':'');
    $('#sidebar-source').textContent=state.source==='demo'?(CFG.spreadsheetId?'Sincronizzazione':'Anteprima dimostrativa'):editor()?'Google Drive connesso':'Expats F.C.';
    $('#sidebar-caption').textContent=editor()?'Gestione autorizzata':state.source==='demo'?(CFG.spreadsheetId?'Dati in caricamento':'Dati dimostrativi'):'Campionato e statistiche';
    document.body.classList.toggle('is-editor',editor());
  }
  function banner() {
    if(state.lastError&&state.source==='drive')return `<div class="status-banner"><span>⚠</span><span>Dati non aggiornati. Ultima sincronizzazione: ${state.lastSync?esc(new Date(state.lastSync).toLocaleString('it-IT')):'non disponibile'}. ${editor()?esc(state.lastError):''}</span></div>`;
    if(state.publicWarnings.length)return `<div class="status-banner">Alcuni dati del campionato non sono aggiornati: ${esc(state.publicWarnings.join(', '))}. Riprova con Aggiorna.</div>`;
    if(state.source==='demo') return `<div class="status-banner"><span>⚠</span><span><strong>Modalità anteprima.</strong> I dati sono quelli trascritti dalla schermata e non vengono salvati su Drive. Configura Google Sheets per attivare la sincronizzazione.${state.lastError?' Errore collegamento: '+esc(state.lastError):''}</span></div>`;
    // I visitatori consultano i dati senza messaggi tecnici sulla sorgente.
    if(!editor())return '';
    return `<div class="status-banner success"><span>●</span><span>Accesso amministratore Google attivo</span></div>`;
  }
  function intro(kicker,title,desc,actions='') {
    // Selettore ben visibile in ogni pagina; la barra superiore rimane dedicata al login.
    const seasonChoice=`<label class="page-season" for="season-select"><span class="page-season-label">◷ STAGIONE</span><select id="season-select" aria-label="Seleziona la stagione visualizzata">${state.view==='rankings'?`<option value="__all__" ${state.rankingsAll?'selected':''}>TUTTE</option>`:''}${state.data.seasons.map(s=>`<option value="${esc(s.id)}" ${s.id===state.seasonId&&!(state.view==='rankings'&&state.rankingsAll)?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>`;
    return `<div class="page-intro"><div class="page-intro-copy"><div class="eyebrow">${esc(kicker)}</div><h1 class="page-title">${esc(title)}</h1><p class="page-subtitle">${esc(desc)}</p></div><div class="intro-season-center">${seasonChoice}</div><div class="intro-tools">${actions?`<div class="intro-buttons">${actions}</div>`:''}</div></div>`;
  }
  const newMatchButton = () => `<button class="btn btn-primary only-editor" data-action="new-match">＋ Registra partita</button>`;
  const empty = (emoji,msg,sub='') => `<div class="empty-state"><div class="empty-emoji">${emoji}</div><strong>${esc(msg)}</strong>${sub?`<p>${esc(sub)}</p>`:''}</div>`;
  function renderDashboard() {
    const s=activeSeason(), t=seasonTotals(s.id), leaders=statsForSeason(s.id), matches=seasonMatches(s.id);
    const kpi = [
      ['GIOCATORI IN ROSA',t.players,'accent-blue'],
      ['CONVOCABILI',t.available,'accent-blue'],
      ['PARTITE GIOCATE',t.matches,'accent-blue'],
      ['GOL SEGNATI',t.scored,'accent-green'],
      ['GOL SUBITI',t.conceded,'accent-red']
    ];
    const card = ([label,value,accent])=>`<div class="stat-card dashboard-kpi"><div class="stat-card-label">${label}</div><div class="stat-value ${accent}">${value}</div></div>`;
    return intro('LA TUA SQUADRA','La stagione in numeri',`Statistiche e andamento · ${s.name}`,newMatchButton())+banner()+
      `<div class="stats-grid dashboard-stats-grid">${kpi.map(card).join('')}</div><div class="panel-grid"><div class="panel"><div class="panel-heading"><div><h2 class="panel-title">⚽ Classifica marcatori</h2><span class="panel-caption">I migliori realizzatori della stagione</span></div><button class="link-btn" data-nav="rankings">Statistiche complete →</button></div>${bars(byKey(leaders,'goalsFor').filter(p=>p.goalsFor>0).slice(0,6),'goalsFor')}</div>
      <div class="panel"><div class="panel-heading"><div><h2 class="panel-title">🎯 Leader assist</h2><span class="panel-caption">Chi crea più occasioni da gol</span></div><button class="link-btn" data-nav="rankings">Vedi tutte →</button></div>${bars(byKey(leaders,'assists').filter(p=>p.assists>0).slice(0,6),'assists',true)}</div></div>
      <div class="panel-grid mt-20"><div class="panel"><div class="panel-heading"><div><h2 class="panel-title">🏟 Ultime partite</h2><span class="panel-caption">Risultati delle partite registrate</span></div><button class="link-btn" data-nav="matches">Tutte le partite →</button></div>${matches.length?matches.slice(-5).reverse().map(matchLine).join(''):empty('📅','Nessuna partita registrata','Puoi conservare le statistiche pregresse e inserire da oggi le nuove partite.')}</div>
      <div class="panel"><div class="panel-heading"><div><h2 class="panel-title">📈 Bilancio stagionale</h2><span class="panel-caption">Solo partite con risultato archiviato</span></div></div><div class="breakdown"><div><span>Vittorie</span><strong class="accent-green">${t.win}</strong></div><div><span>Pareggi</span><strong class="accent-yellow">${t.draw}</strong></div><div><span>Sconfitte</span><strong class="accent-red">${t.loss}</strong></div><div><span>Gol risultanti dai punteggi / subiti</span><strong>${matches.reduce((sum,m)=>sum+positiveInt(m.goalsFor),0)} / ${t.conceded}</strong></div></div><p class="notice">I gol segnati della panoramica provengono dalle statistiche individuali e dagli autogol a favore; i gol subiti provengono dai risultati. Se mancano partite o marcatori nello storico, i totali possono differire.</p></div></div>`;
  }
  function bars(items,key,blue=false,career=false) {
    if(!items.length) return empty('📊','Nessun dato per questa classifica');
    const max=Math.max(1,...items.map(p=>p[key]));
    return `<div class="bars-list">${items.map((p,i)=>`<div class="bar-row"><span class="bar-rank ${i===0?'first':''}">${String(i+1).padStart(2,'0')}</span><span class="bar-person">${esc(name(p))}<small>${career?`${p.careerSeasons} ${p.careerSeasons===1?'stagione':'stagioni'}`:`#${esc(p.number)} · ${esc(rolesText(p.role))}`}</small></span><div class="bar-track"><div class="bar-fill ${blue?'blue':''}" style="width:${Math.round(100*p[key]/max)}%"></div></div><span class="bar-value">${p[key]}</span></div>`).join('')}</div>`;
  }
  function playerRows() {
    const list=statsForSeason(activeSeason().id).filter(p=>{
      if(state.rosterScope==='season' && !isMember(p.id,state.seasonId))return false;
      const q=state.search.trim().toLocaleLowerCase('it');
      return (state.filter==='TUTTI'||effectiveStatus(p)===state.filter) && (`${name(p)} ${p.number} ${p.keeperNumber??''} ${rolesText(p.role)}`.toLocaleLowerCase('it').includes(q));
    });
    const {key,dir}=state.sort;
    list.sort((a,b)=>{
      const av=key==='seasons'?seasonsPlayed(a.id):key==='role'?rolesText(a.role):key==='goals'?a.goalsFor:key==='status'?effectiveStatus(a):a[key],bv=key==='seasons'?seasonsPlayed(b.id):key==='role'?rolesText(b.role):key==='goals'?b.goalsFor:key==='status'?effectiveStatus(b):b[key];
      return (typeof av==='number'&&typeof bv==='number'?av-bv:String(av||'').localeCompare(String(bv||''),'it'))*dir || name(a).localeCompare(name(b),'it');
    });
    return list;
  }
  function playersTable() {
    const rows=playerRows();
    if(!rows.length)return `<tr><td colspan="${isAfterFirstSeason(state.seasonId)?13:12}">${empty('🔎','Nessun giocatore trovato')}</td></tr>`;
    const maximum=Object.fromEntries(keys.map(k=>[k,Math.max(1,...rows.map(r=>k==='goals'?r.goalsFor:positiveInt(r[k])))]));
    const metric=(p,k)=>{
      const hasConceded=k==='goals'&&p.goalsConceded>0;
      const value=k==='goals'?rosterGoalText(p):positiveInt(p[k]);
      const visual=k==='goals'?p.goalsFor:positiveInt(p[k]);
      return `<td class="metric-cell metric-${k} ${hasConceded?'keeper-goals':''}" title="${hasConceded?'Gol fatti / gol subiti':'Statistica stagionale'}"><div class="metric-value">${esc(value)}</div>${hasConceded?'':`<div class="metric-track"><span style="width:${Math.min(100,Math.round(100*visual/maximum[k]))}%"></span></div>`}</td>`;
    };
    return rows.map((p,i)=>`<tr class="clickable" data-player="${esc(p.id)}" title="Dettaglio ${esc(name(p))}"><td class="row-index">${i+1}</td><td class="col-shirt">${playerJerseys(p,false,state.seasonId)}</td><td class="col-name">${esc(p.firstName)}</td><td class="col-name">${esc(p.lastName)}</td><td class="inline-cell role-cell">${roleCell(p.role,p.id)}</td><td class="inline-cell status-cell">${statusForDisplay(p)}</td>${isAfterFirstSeason(state.seasonId)?`<td class="num season-num">${seasonsPlayed(p.id)}</td>`:''}${keys.map(k=>metric(p,k)).join('')}</tr>`).join('');
  }
  function renderPlayers() {
    return intro('ROSA UFFICIALE','I nostri giocatori','Maglia, ruoli multipli e stato indipendenti per stagione, modificabili dalla rosa e dalla scheda giocatore.',`<button class="btn btn-secondary" data-action="export">↓ Esporta CSV</button><button class="btn btn-primary only-editor" data-action="new-player">＋ Nuovo giocatore</button>`)+banner()+
      `<div class="toolbar"><button class="btn btn-secondary only-editor" data-action="manage-roles">🎨 Ruoli e colori</button><button class="btn btn-secondary only-editor" data-action="manage-states">🎨 Stati e colori</button><select id="roster-scope" class="filter-select" aria-label="Rosa della stagione"><option value="season" ${state.rosterScope==='season'?'selected':''}>Rosa stagione</option><option value="all" ${state.rosterScope==='all'?'selected':''}>Tutti i giocatori</option></select><input id="player-search" class="search" type="search" placeholder="Cerca per nome, maglia o ruolo..." value="${esc(state.search)}" aria-label="Cerca giocatore"><select id="status-filter" class="filter-select" aria-label="Filtra per stato"><option value="TUTTI" ${state.filter==='TUTTI'?'selected':''}>Tutti gli stati</option>${availableStates().map(item=>{const x=item.id;return `<option value="${x}" ${state.filter===x?'selected':''}>${statusText(x)}</option>`}).join('')}</select></div>
      <div class="table-shell"><table class="data-table roster-table"><thead><tr><th class="col-count" title="Numerazione progressiva delle righe visualizzate">N°</th><th class="sortable" data-sort="number" title="Numero di maglia">Maglia${state.sort.key==='number'?(state.sort.dir===1?' ↑':' ↓'):''}</th>${[['firstName','Nome'],['lastName','Cognome'],['role','Ruolo'],['status','Stato'],...(isAfterFirstSeason(state.seasonId)?[['seasons','Stagioni']]:[]),['called','Conv.'],['played','Pres.'],['goals','Gol'],['assists','Assist'],['yellow','Gialli'],['red','Rossi']].map(([k,label])=>`<th class="sortable" data-sort="${k}">${label}${state.sort.key===k?(state.sort.dir===1?' ↑':' ↓'):''}</th>`).join('')}</tr></thead><tbody id="players-tbody">${playersTable()}</tbody></table></div><p class="notice">N° = posizione progressiva nella tabella · Maglia = numero scelto dal giocatore; con ruoli misti due maglie (azzurra e arancione), ciascuna con numero stagionale indipendente. Le barre confrontano i valori della stessa colonna nella rosa visualizzata. I gol subiti sono negativi e senza barra; per i giocatori con ruoli da portiere e movimento sono sempre visibili due valori (es. 0 / −3), anche se i gol fatti sono zero. Clicca sulla matita accanto ai badge Ruolo o sul menu Stato per modificarli solo nella stagione scelta. Le maglie doppie (azzurra/arancione) si attivano per i ruoli misti anche se il catalogo contiene tipi statistici personalizzati. La colonna Ruolo dispone i badge in verticale per mantenere compatta la tabella. Per cambiare maglia, apri Modifica giocatore. Apri la scheda di un giocatore per rimuoverlo dalla rosa della stagione senza cancellarne lo storico. La colonna Stagioni appare dalla seconda stagione e conta solo quelle fino alla stagione scelta.</p>`;
  }
  // Prima visualizza gli eventi collegati, poi usa il riepilogo aggregato
  // per le vecchie partite non ancora trasformate in eventi singoli.
  function matchEventSummary(m){
    const events=(state.data.goalEvents||[]).filter(g=>g.matchId===m.id);
    if(events.length){
      const parts=events.map((e,i)=>{
        const scorer=state.data.players.find(p=>p.id===e.scorerId);
        const assistant=state.data.players.find(p=>p.id===e.assistId);
        return `<div class="goal-event-summary"><span class="goal-event-number">${i+1}° gol</span><span>⚽ <strong>${e.type==='AUTOGOL'?'Autogol avversario':e.type==='SCONOSCIUTO'?'Marcatore non indicato':scorer?esc(name(scorer)):'Sconosciuto'}</strong></span>${assistant?`<span class="goal-event-assist">🎯 ${esc(name(assistant))}</span>`:''}</div>`;
      });
      return `<div class="match-event-summary">${parts.join('')}</div>`;
    }
    const rows=state.data.lineups.filter(l=>l.matchId===m.id);
    const contrib=k=>rows.map(l=>{const p=state.data.players.find(p=>p.id===l.playerId),n=k==='goals'?goalParts(l).scored:positiveInt(l.assists);return p&&n?`${esc(name(p))}${n>1?' (${n})':''}`:null;}).filter(Boolean);
    const g=contrib('goals'),a=contrib('assists');
    return g.length||a.length?`<div class="match-legacy-summary">${g.length?`<div><strong>⚽ Marcatori</strong><span>${g.join(', ')}</span></div>`:''}${a.length?`<div><strong>🎯 Assist</strong><span>${a.join(', ')}</span></div>`:''}</div>`:'';
  }
  const matchLine = m=>{const f=fixture(m),clubName = team => isExpatsTeam(team) ? `<strong class="expats-team-in-match">${esc(team)}</strong>` : esc(team);
    return `<div class="result-line clickable" data-match="${esc(m.id)}"><div class="match-line-main"><div class="opponent">${clubName(f.home)} <span class="muted">vs</span> ${clubName(f.away)}</div><div class="meta">${localeDate(m.date)} · ${esc(m.venue==='T'?'Trasferta':'Casa')} · ${esc(m.competition||'Campionato')}${m.noStats?' · Statistiche individuali escluse':''}</div>${matchEventSummary(m)}</div><div class="results-head"><span class="chip ${matchResult(m)==='W'?'success':matchResult(m)==='D'?'warning':'danger'}">${resultLabel(matchResult(m))}</span><span class="score">${f.homeGoals} : ${f.awayGoals}</span>${canDeleteMatch()?`<button type="button" class="btn btn-danger btn-small match-delete-btn" data-action="delete-match" data-id="${esc(m.id)}" aria-label="Elimina partita contro ${esc(m.opponent)}">✕ Elimina</button>`:''}</div></div>`;};
  function renderMatches() {
    const s=activeSeason(), matches=seasonMatches(s.id),t=seasonTotals(s.id);
    // La suddivisione Casa/Trasferta usa i risultati registrati nella stagione,
    // senza incidere sui totali individuali o sul database.
    const split={C:{matches:0,win:0,draw:0,loss:0},T:{matches:0,win:0,draw:0,loss:0}};
    for(const m of matches){
      const stats=split[m.venue==='T'?'T':'C'];
      stats.matches++;
      const result=matchResult(m);
      if(result==='W')stats.win++;
      else if(result==='D')stats.draw++;
      else stats.loss++;
    }
    const cards=[
      ['PARTITE',t.matches,'matches','accent-blue'],
      ['VITTORIE',t.win,'win','accent-green'],
      ['PAREGGI',t.draw,'draw','accent-yellow'],
      ['SCONFITTE',t.loss,'loss','accent-red']
    ];
    const kpi=cards.map(([label,total,key,color])=>`<div class="stat-card match-kpi-card">
      <div class="stat-card-label">${label}</div>
      <div class="stat-value ${color}">${total}</div>
      <div class="match-kpi-split">
        <div class="match-kpi-place match-kpi-home" aria-label="${label.toLowerCase()} in casa: ${split.C[key]}">
          <div class="match-kpi-place-label"><span aria-hidden="true">🏠</span><span>Casa</span></div>
          <strong class="match-kpi-place-count">${split.C[key]}</strong>
        </div>
        <div class="match-kpi-place match-kpi-away" aria-label="${label.toLowerCase()} in trasferta: ${split.T[key]}">
          <div class="match-kpi-place-label"><span aria-hidden="true">✈</span><span>Trasferta</span></div>
          <strong class="match-kpi-place-count">${split.T[key]}</strong>
        </div>
      </div>
    </div>`).join('');
    return intro('CALENDARIO E RISULTATI','Partite della stagione',`Risultati e distinte archiviate · ${s.name}`,`<button class="btn btn-secondary only-editor" data-action="import-results">⇧ Importa risultati CSV</button>${newMatchButton()}`)+banner()+
      `<div class="stats-grid match-kpi-grid">${kpi}</div>
      <div class="panel"><div class="panel-heading"><h2 class="panel-title">Elenco incontri</h2><span class="panel-caption">${matches.length} partite · ordine cronologico (dalla più vecchia)</span></div>${matches.length?matches.map(matchLine).join(''):empty('⚽','Non sono ancora state registrate partite','Le nuove partite incrementeranno automaticamente presenze, convocazioni e statistiche.')}</div>`;
  }
  function renderRankings() {
    const s=activeSeason(), all=state.rankingsAll, st=all?statsForAllSeasons():statsForSeason(s.id);
    const sections=[['⚽ Marcatori','goalsFor','Reti segnate'],['🎯 Assist','assists','Passaggi decisivi'],['📋 Convocazioni','called','Chiamate in squadra'],['👟 Presenze','played','Partite disputate'],['🟨 Cartellini gialli','yellow','Ammonizioni'],['🟥 Cartellini rossi','red','Espulsioni']];
    return intro('RECORD INDIVIDUALI','Statistiche giocatori',all?'Statistiche cumulative di tutte le stagioni.':`I protagonisti della ${s.name.toLowerCase()}.`)+banner()+`<div class="panel-grid">${sections.map(([title,key,desc])=>`<div class="panel"><div class="panel-heading"><div><h2 class="panel-title">${title}</h2><span class="panel-caption">${desc}</span></div></div>${bars(byKey(st,key).filter(p=>p[key]>0).slice(0,all?st.length:8),key,key==='assists'||key==='played',all)}</div>`).join('')}</div>`;
  }

  // --- Campionato CSI Parma: dati importati dall'utente, NON letti automaticamente da Tuttocampo ---
  const LEAGUE_SOURCE='https://www.tuttocampo.it/EmiliaRomagna/PR/AmatoriCSI/GironeACalcioa7OpenBParma';
  const leagueLatest=(rows,sid)=>{
    const selected=(rows||[]).filter(r=>r.seasonId===sid);
    if(!selected.length)return {batch:'',rows:[]};
    const batch=[...new Set(selected.map(r=>r.batch))].sort().at(-1);
    return {batch,rows:selected.filter(r=>r.batch===batch)};
  };
  // v1.17: quattro widget effettivamente disponibili: Classifica, Risultati,
  // Ultima partita (URL ufficiale /Partita/) e Prossima partita.
  // Manteniamo il tipo legacy 'Partite' leggibile, senza modificare il database.
  const LEAGUE_WIDGET_TYPES=['Classifica','Risultati','UltimaPartita','ProssimaPartita','Partite'];
  const LEAGUE_WIDGET_VISIBLE=['Classifica','Risultati','UltimaPartita','ProssimaPartita'];
  const LEAGUE_WIDGET_LABELS={Classifica:'Classifica',Risultati:'Risultati',UltimaPartita:'Ultima partita',ProssimaPartita:'Prossima partita',Partite:'Partite (vecchio widget)'};
  function leagueWidgetUrl(raw,kind='') {
    let value=String(raw||'').trim();
    if(!value)return '';
    const src=value.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if(src)value=src[1].replace(/&amp;/gi,'&');
    let url;
    try{url=new URL(value);}catch(_){throw new Error('Incolla il link del widget Tuttocampo oppure il codice iframe.');}
    if(url.protocol!=='https:'||!['www.tuttocampo.it','tuttocampo.it','b-static.tuttocampo.it'].includes(url.hostname)||url.username||url.password)
      throw new Error('Sono ammessi soltanto widget HTTPS ufficiali di Tuttocampo.');
    // Su alcune configurazioni la fonte aggiunge una variante numerica e ?y=AAAA-AA.
    const match=url.pathname.match(/^\/(Widget|WidgetV2)\/(Classifica|Risultati|Partita|UltimaPartita|ProssimaPartita|Partite|Calendario)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:\/(\d{1,2}))?\/?$/i);
    if(!match)throw new Error('Il codice non corrisponde a un widget Tuttocampo riconosciuto.');
    const actual=match[2].toLowerCase();
    const expected={Classifica:['classifica'],Risultati:['risultati'],UltimaPartita:['partita','ultimapartita'],ProssimaPartita:['prossimapartita'],Partite:['partite','calendario']};
    if(kind && !(expected[kind]||[]).includes(actual))
      throw new Error(`Il campo ${LEAGUE_WIDGET_LABELS[kind]||kind} non può usare il widget ${match[2]}.`);
    if([...url.searchParams.keys()].some(k=>k!=='y')||url.searchParams.getAll('y').length>1||url.hash)
      throw new Error('Il link contiene parametri non previsti dal widget.');
    const year=url.searchParams.get('y');
    if(year && !/^20\d{2}-\d{2}$/.test(year))throw new Error('Il parametro stagione del widget non è valido.');
    const fixed=`https://${url.hostname}/${match[1]}/${match[2]}/${match[3]}`+(match[4]?`/${match[4]}`:'');
    return fixed+(year?`?y=${year}`:'');
  }
  // v1.21: nel 2025/26 Expats F.C. era nel Girone B, NON nel Girone A.
  // Il vecchio ID era sbagliato. Blocchiamo il codice anche se salvato su Google
  // Sheets. Non inventiamo un nuovo UUID: va ricavato dal widget del girone B.
  const HISTORICAL_2025_26_CLASSIFICA='https://www.tuttocampo.it/2025-26/EmiliaRomagna/AmatoriCSI/GironeBCalcioa7OpenBParma/Classifica';
  const HISTORICAL_2025_26_CALENDARIO='https://www.tuttocampo.it/2025-26/EmiliaRomagna/AmatoriCSI/GironeBCalcioa7OpenBParma/Calendario';
  const INVALID_2025_26_WIDGET_ID='e5e9837f-be81-470f-be74-5a3b7dfd9d52';
  const isLeague2025_26=sid=>/^2025\s*\/\s*(?:26|2026)$/.test(String(state.data.seasons.find(s=>s.id===sid)?.name||'').trim());
  const getLeagueWidget=(sid,type)=>{
    const entry=(state.data.leagueWidgets||[]).find(x=>x.seasonId===sid&&x.type===type);
    const candidate=entry?.url||'';
    if(!candidate)return '';
    // Evita di mostrare dati del girone sbagliato anche quando il codice
    // precedente e' ancora salvato nel foglio CampionatoWidget.
    if(isLeague2025_26(sid)&&candidate.toLowerCase().includes(INVALID_2025_26_WIDGET_ID))return '';
    try{return leagueWidgetUrl(candidate,type);}catch(_){return '';}
  };
  const wrongHistoricWidgetSaved=sid=>isLeague2025_26(sid)&&(state.data.leagueWidgets||[]).some(x=>x.seasonId===sid&&String(x.url||'').toLowerCase().includes(INVALID_2025_26_WIDGET_ID));
  // v1.21: widget campionato in layout classico senza ridimensionamento.
  // Lo sfondo bianco esterno e' sostituito dall'effetto grafico CSS sul frame.
  // Non accediamo al DOM di Tuttocampo: rimane un iframe cross-origin.
  // v1.35: i frame di partita sono una visualizzazione statica e ritagliata,
  // senza filtri ai colori o agli stemmi. I risultati rimangono visibili
  // integralmente alla dimensione configurata; su touch non catturano lo scroll.
  // Il contenuto cross-origin non è misurabile automaticamente.
  const embedLeagueWidget=(url,title,type)=>{
    const matchWidget=type==='UltimaPartita'||type==='ProssimaPartita';
    return `<div class="league-embed-wrap ${matchWidget?'league-embed-wrap-match':''}">${matchWidget?'':`<div class="league-embed-head"><span class="league-embed-mark">Dati Tuttocampo</span><span>Aggiornamento gestito dalla fonte</span></div>`}<iframe class="league-embed league-embed-${type.toLowerCase()}" src="${esc(url)}" title="${esc(title)}" loading="lazy" scrolling="no" sandbox="allow-scripts allow-same-origin allow-popups" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  };
  const leagueStamp=batch=>batch?new Date(batch).toLocaleString('it-IT',{dateStyle:'medium',timeStyle:'short'}):'Nessuna importazione';
  function renderLeague() {
    const season=activeSeason(),standings=leagueLatest(state.data.leagueStandings,season.id),fixtures=leagueLatest(state.data.leagueFixtures,season.id);
    const standingsRows=[...standings.rows].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf||a.team.localeCompare(b.team,'it'));
    const fixtureRows=[...fixtures.rows].sort((a,b)=>String(a.date).localeCompare(String(b.date))||num(a.round)-num(b.round)||a.home.localeCompare(b.home,'it'));
    const widgetClassifica=getLeagueWidget(season.id,'Classifica');
    const widgetRisultati=getLeagueWidget(season.id,'Risultati');
    const widgetPartite=getLeagueWidget(season.id,'Partite'); // widget legacy (non configurato nelle nuove installazioni)
    const widgetUltima=getLeagueWidget(season.id,'UltimaPartita');
    const widgetProssima=getLeagueWidget(season.id,'ProssimaPartita');
    const widgetMode=!!(widgetClassifica||widgetRisultati||widgetUltima||widgetProssima||widgetPartite);
    // Le righe degli iframe esterni non sono stilizzabili: lo storico già
    // importato viene mostrato come tabella nativa, con l'oro sugli Expats.
    // I widget live della stagione corrente restano invariati.
    const nativeHistoricClassifica=isLeague2025_26(season.id)&&standingsRows.length>0;
    const nativeHistoricCalendario=isLeague2025_26(season.id)&&fixtureRows.length>0;
    const heading=intro(`CSI PARMA · CALCIO A 7 OPEN B · GIRONE ${isLeague2025_26(season.id)?'B':'A'}`,'Campionato',`Classifica, calendario e risultati · ${season.name}`,
      `<button class="btn btn-primary only-editor" data-action="league-widgets">⚙ Collega widget</button>`);
    const historicSource=isLeague2025_26(season.id);
    const historicLinks=`<div class="league-source-links"><a href="${HISTORICAL_2025_26_CLASSIFICA}" target="_blank" rel="noopener noreferrer">Fonte classifica 2025/26 ↗</a><a href="${HISTORICAL_2025_26_CALENDARIO}" target="_blank" rel="noopener noreferrer">Fonte calendario 2025/26 ↗</a></div>`;
    const sourcePanel=!editor()?'':historicSource?
      `<div class="league-source"><div><strong>Stagione 2025/26 · Girone B</strong><p>Fonti storiche corrette: classifica e calendario del Girone B Calcio a 7 Open B Parma. Le pagine normali di Tuttocampo non sono widget incorporabili: per visualizzare i dati qui occorre collegare i widget ufficiali di quel girone oppure importarli in Google Sheets. Non saranno mostrati i vecchi widget del girone sbagliato. ${wrongHistoricWidgetSaved(season.id)?'Il vecchio codice risulta ancora salvato ma viene ignorato.':''} Le statistiche individuali restano inalterate.</p>${historicLinks}<div class="league-import-actions only-editor"><button type="button" class="btn btn-secondary btn-small" data-action="league-import" data-kind="classifica">Importa classifica</button><button type="button" class="btn btn-secondary btn-small" data-action="league-import" data-kind="calendario">Importa calendario</button></div></div><span class="chip neutral">${widgetMode?'Widget collegato':'Fonti Girone B'}</span></div>`:
      (widgetMode?
      `<div class="league-source"><div><strong>Campionato integrato</strong><p>Classifica e risultati vengono visualizzati da Tuttocampo direttamente nell'app; i dati individuali degli Expats non vengono modificati.</p></div><span class="chip success">Widget collegati</span></div>`:
      `<div class="league-source"><div><strong>Campionato nella tua app</strong><p>Per visualizzare qui la classifica e le partite sempre aggiornate, collega una sola volta i widget ufficiali del girone dal pulsante “Collega widget”. In alternativa puoi usare le importazioni CSV già disponibili.</p></div><span class="chip neutral">Fonte da collegare</span></div>`);
    const tabs=`<div class="league-tabs" role="tablist" aria-label="Sezioni campionato"><button type="button" role="tab" aria-selected="${state.leagueTab==='classifica'}" class="${state.leagueTab==='classifica'?'selected':''}" data-action="league-tab" data-tab="classifica">Classifica</button><button type="button" role="tab" aria-selected="${state.leagueTab==='calendario'}" class="${state.leagueTab==='calendario'?'selected':''}" data-action="league-tab" data-tab="calendario">Calendario e risultati</button></div>`;
    const sourceCredit=`<p class="league-credit">Fonte dei widget: Tuttocampo. I dati visualizzati nel riquadro esterno sono gestiti dalla fonte, non vengono copiati nelle statistiche dei giocatori. Se un widget non carica, verifica il codice di incorporamento fornito da Tuttocampo.</p>`;
    if(state.leagueTab==='classifica'){
      if(widgetClassifica&&!nativeHistoricClassifica)return heading+banner()+sourcePanel+tabs+`<div class="panel league-embedded-panel"><div class="panel-heading"><h2 class="panel-title">Classifica · ${esc(season.name)}</h2></div>${embedLeagueWidget(widgetClassifica,'Classifica CSI Parma '+season.name,'Classifica')}</div>`+sourceCredit;
      const body=standingsRows.length?`<div class="table-shell"><table class="data-table league-table"><thead><tr><th>POS.</th><th>Squadra</th><th>PG</th><th>V</th><th>N</th><th>P</th><th>GF</th><th>GS</th><th>DR</th><th>PT</th></tr></thead><tbody>${standingsRows.map((r,i)=>`<tr class="${isExpatsTeam(r.team)?'league-expats':''}"><td class="league-rank">${i+1}</td><td class="league-team ${isExpatsTeam(r.team)?'league-team-expats':''}">${esc(r.team)}</td><td>${r.pg}</td><td>${r.win}</td><td>${r.draw}</td><td>${r.loss}</td><td>${r.gf}</td><td>${r.ga}</td><td>${r.gf-r.ga}</td><td class="league-points">${esc(r.pts)}</td></tr>`).join('')}</tbody></table></div>`:empty('🏆','Classifica non ancora collegata','Collega il widget Classifica del girone per visualizzare i dati automaticamente qui dentro.');
      return heading+banner()+sourcePanel+tabs+`<div class="panel"><div class="panel-heading"><div><h2 class="panel-title">Classifica · ${esc(season.name)}</h2><span class="panel-caption">${standingsRows.length} squadre · Ultima importazione: ${leagueStamp(standings.batch)}</span></div><button class="btn btn-secondary only-editor" data-action="league-import" data-kind="classifica">⇧ CSV</button></div>${body}</div>`+sourceCredit;
    }
    if((widgetRisultati||widgetUltima||widgetProssima||widgetPartite)&&!nativeHistoricCalendario){
      const parts=[];
      const gameCards=[];
      if(widgetUltima)gameCards.push(`<div class="panel league-embedded-panel"><div class="panel-heading"><h2 class="panel-title">Ultima partita · ${esc(season.name)}</h2></div>${embedLeagueWidget(widgetUltima,'Ultima partita CSI Parma '+season.name,'UltimaPartita')}</div>`);
      if(widgetProssima)gameCards.push(`<div class="panel league-embedded-panel"><div class="panel-heading"><h2 class="panel-title">Prossima partita · ${esc(season.name)}</h2></div>${embedLeagueWidget(widgetProssima,'Prossima partita CSI Parma '+season.name,'ProssimaPartita')}</div>`);
      if(gameCards.length)parts.push(`<div class="league-match-cards">${gameCards.join('')}</div>`);
      if(widgetRisultati)parts.push(`<div class="panel league-embedded-panel"><div class="panel-heading"><h2 class="panel-title">Risultati · ${esc(season.name)}</h2></div>${embedLeagueWidget(widgetRisultati,'Risultati CSI Parma '+season.name,'Risultati')}</div>`);
      if(widgetPartite)parts.push(`<div class="panel league-embedded-panel"><div class="panel-heading"><h2 class="panel-title">Partite (widget precedente) · ${esc(season.name)}</h2></div>${embedLeagueWidget(widgetPartite,'Partite CSI Parma '+season.name,'Partite')}</div>`);
      return heading+banner()+sourcePanel+tabs+parts.join('')+sourceCredit;
    }
    const rows=fixtureRows.length?`<div class="table-shell"><table class="data-table league-table"><thead><tr><th>Giornata</th><th>Data</th><th>Casa</th><th>Risultato</th><th>Trasferta</th></tr></thead><tbody>${fixtureRows.map(r=>`<tr class="${isExpatsFixture(r.home,r.away)?'league-expats':''}"><td>${esc(r.round||'—')}</td><td>${r.date?esc(localeDate(r.date)):'Da definire'}</td><td class="league-team ${isExpatsTeam(r.home)?'league-team-expats':''}">${esc(r.home)}</td><td class="league-score">${r.hg===null||r.ag===null?'–':`${r.hg} – ${r.ag}`}</td><td class="league-team ${isExpatsTeam(r.away)?'league-team-expats':''}">${esc(r.away)}</td></tr>`).join('')}</tbody></table></div>`:empty('📅','Calendario non ancora collegato','Collega il widget Risultati, Ultima partita o Prossima partita per visualizzare gli incontri direttamente qui.');
    return heading+banner()+sourcePanel+tabs+`<div class="panel"><div class="panel-heading"><div><h2 class="panel-title">Calendario e risultati · ${esc(season.name)}</h2><span class="panel-caption">${fixtureRows.length} incontri · Ultima importazione: ${leagueStamp(fixtures.batch)}</span></div><button class="btn btn-secondary only-editor" data-action="league-import" data-kind="calendario">⇧ CSV</button></div>${rows}</div>`+sourceCredit;
  }
  function leagueWidgetsDialog(){
    if(!editor())return;
    const season=activeSeason();
    const types=[...LEAGUE_WIDGET_VISIBLE];
    // Permetti ancora di modificare eventuali widget Partite già configurati prima della v1.17.
    if((state.data.leagueWidgets||[]).some(x=>x.seasonId===season.id&&x.type==='Partite'))types.push('Partite');
    const widgets=Object.fromEntries(types.map(type=>[type,getLeagueWidget(season.id,type)]));
    const fields=types.map(type=>`<div class="field"><label for="league-widget-${type}">Widget ${LEAGUE_WIDGET_LABELS[type]}</label><textarea id="league-widget-${type}" class="form-control league-widget-input" rows="2" spellcheck="false" placeholder="Incolla il codice iframe o il link del widget ${LEAGUE_WIDGET_LABELS[type]}">${esc(widgets[type])}</textarea></div>`).join('');
    modal('Collega i widget ufficiali del campionato',`<div class="modal-explainer">Stagione <strong>${esc(season.name)}</strong>. ${isLeague2025_26(season.id)?`Per il 2025/26 usa i widget del <strong>Girone B</strong>, partendo dalle pagine ufficiali: <a href="${HISTORICAL_2025_26_CLASSIFICA}" target="_blank" rel="noopener noreferrer">Classifica</a> e <a href="${HISTORICAL_2025_26_CALENDARIO}" target="_blank" rel="noopener noreferrer">Calendario</a>. I precedenti codici del Girone A sono errati.`:'Incolla i codici ufficiali del girone corrente.'} Inserisci i codici per <strong>Classifica</strong>, <strong>Risultati</strong>, <strong>Ultima partita</strong> e <strong>Prossima partita</strong>. Il widget Ultima partita può avere un indirizzo <code>/WidgetV2/Partita/…</code>.</div><div class="field-grid">${fields}</div><p class="notice">Una pagina /Classifica o /Calendario non è un codice widget. Sono ammessi soltanto indirizzi widget ufficiali Tuttocampo. Le statistiche dei giocatori non vengono modificate.</p>`,
    `<button class="btn btn-primary" data-action="league-widgets-save">Salva collegamenti su Google Drive</button>`,true);
  }
  async function leagueWidgetsSave(){
    if(!editor())return;
    const seasonId=state.seasonId;
    const rows=[];
    try {
      for(const type of LEAGUE_WIDGET_TYPES){
        const input=document.getElementById('league-widget-'+type);
        if(!input)continue; // Il campo legacy non viene sovrascritto se non compare.
        rows.push({type,url:leagueWidgetUrl(input.value,type)});
      }
    }catch(err){toast(safeError(err),true);return;}
    const operations=rows.map(r=>{
      const old=(state.data.leagueWidgets||[]).find(x=>x.seasonId===seasonId&&x.type===r.type);
      return {sheet:'CampionatoWidget',...(old?{row:old._row}:{}),rows:[[seasonId,r.type,r.url,new Date().toISOString()]]};
    });
    const ok=await withBusy(()=>writeAtomic(operations));
    if(ok){state.leagueTab='classifica';navigate('league');}
  }
  function leagueImportDialog(kind){
    if(!editor())return;
    if(!['classifica','calendario'].includes(kind))return;
    state.leagueImport=null;
    const header=kind==='classifica'?'Squadra;PG;V;N;P;GF;GS;Punti':'Giornata;Data;Casa;Trasferta;GolCasa;GolTrasferta';
    const example=kind==='classifica'?'Squadra Esempio;3;2;1;0;8;4;7':'1;2026-10-01;Squadra Casa;Squadra Trasferta;2;1';
    const body=`<div class="modal-explainer">Importazione <strong>${kind==='classifica'?'classifica':'calendario e risultati'}</strong> nella stagione <strong>${esc(activeSeason().name)}</strong>. I dati sono copiati dalla fonte esterna: l'app non interroga automaticamente Tuttocampo. Ogni importazione sostituisce la vista precedente senza cancellarne le vecchie versioni dal foglio.</div><div class="field"><label for="league-csv-file">File CSV (opzionale)</label><input class="form-control" id="league-csv-file" type="file" accept=".csv,.txt,text/csv,text/plain"></div><div class="field" style="margin-top:14px"><label for="league-csv-paste">CSV con intestazioni</label><textarea class="form-control csv-input" id="league-csv-paste" rows="9" placeholder="${esc(header+'\n'+example)}"></textarea></div><p class="notice">Le righe di esempio sono soltanto un modello. Nessun dato verrà salvato senza conferma. Separatore ; , oppure TAB.</p><div id="league-import-preview" aria-live="polite"></div>`;
    modal(kind==='classifica'?'Importa classifica':'Importa calendario e risultati',body,`<button class="btn btn-secondary" data-action="league-download" data-kind="${kind}">↓ Modello CSV</button><button class="btn btn-secondary" data-action="league-validate" data-kind="${kind}">Verifica</button><button class="btn btn-primary" id="league-import-save" data-action="league-save" data-kind="${kind}" disabled>Salva su Google Drive</button>`,true);
  }
  function leagueParseCsv(text,kind){
    const input=String(text||'').replace(/^\uFEFF/,'').trim();if(!input)throw new Error('Incolla il CSV o carica un file.');
    const first=input.split(/\r?\n/,1)[0];const delimiter=[';','\t',','].sort((a,b)=>first.split(b).length-first.split(a).length)[0];
    const raw=[];let row=[],col='',quoted=false;
    for(let i=0;i<input.length;i++){
      const c=input[i];if(c==='"'){if(quoted&&input[i+1]==='"'){col+='"';i++;}else quoted=!quoted;}
      else if(c===delimiter&&!quoted){row.push(col.trim());col='';}
      else if((c==='\r'||c==='\n')&&!quoted){if(c==='\r'&&input[i+1]==='\n')i++;row.push(col.trim());if(row.some(Boolean))raw.push(row);row=[];col='';}
      else col+=c;
    }
    if(quoted)throw new Error('CSV non valido: virgolette non chiuse.');row.push(col.trim());if(row.some(Boolean))raw.push(row);
    if(raw.length<2)throw new Error('Occorrono intestazione e almeno una riga.');
    const canonical=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const header=raw.shift().map(canonical);
    const aliases=kind==='classifica'?{
      team:['squadra','team'],pg:['pg','giocate','partitegiocate'],win:['v','vittorie'],draw:['n','pareggi','x'],loss:['p','sconfitte'],gf:['gf','golfatti'],ga:['gs','golsubiti'],pts:['punti','pt','pts','punteggio']
    }:{round:['giornata','turno','giorno'],date:['data','date'],home:['casa','squadracasa','home'],away:['trasferta','squadratrasferta','away'],hg:['golcasa','golhome','gc'],ag:['goltrasferta','golaway','gt']};
    const idx={};for(const [key,names] of Object.entries(aliases)){idx[key]=header.findIndex(x=>names.includes(x));if(idx[key]===-1)throw new Error('Colonna mancante: '+names[0]);}
    const isInt=x=>/^\d{1,3}$/.test(String(x));
    const seen=new Set();return raw.map((r,i)=>{
      const at=key=>String(r[idx[key]]??'').trim();let value;
      if(kind==='classifica'){
        if(!at('team')||!['pg','win','draw','loss','gf','ga','pts'].every(k=>isInt(at(k))))throw new Error(`Riga ${i+2}: dati classifica mancanti o non validi.`);
        value={team:at('team'),pg:Number(at('pg')),win:Number(at('win')),draw:Number(at('draw')),loss:Number(at('loss')),gf:Number(at('gf')),ga:Number(at('ga')),pts:Number(at('pts'))};
        if(value.win+value.draw+value.loss!==value.pg)throw new Error(`Riga ${i+2}: V+N+P deve essere uguale a PG.`);
        if(value.pts>3*value.pg)throw new Error(`Riga ${i+2}: punti superiori al massimo teorico.`);
      }else{
        const dt=at('date'),date=dt?padDate(dt):'';
        if(!at('home')||!at('away')||at('home').toLowerCase()===at('away').toLowerCase()||dt&&!/^\d{4}-\d{2}-\d{2}$/.test(date)|| !([at('hg'),at('ag')].every(x=>!x)||[at('hg'),at('ag')].every(isInt)))throw new Error(`Riga ${i+2}: calendario o risultato non valido.`);
        value={round:at('round'),date,home:at('home'),away:at('away'),hg:at('hg')===''?null:Number(at('hg')),ag:at('ag')===''?null:Number(at('ag'))};
      }
      const key=kind==='classifica'?value.team.toLocaleLowerCase('it'):[value.round,value.date,value.home.toLocaleLowerCase('it'),value.away.toLocaleLowerCase('it')].join('|');
      if(seen.has(key))throw new Error(`Riga ${i+2}: voce duplicata.`);seen.add(key);return value;
    });
  }
  function leagueValidate(kind){
    const output=$('#league-import-preview');if(!output)return;
    try{
      const csv=$('#league-csv-paste').value,rows=leagueParseCsv(csv,kind);
      if(rows.length>500)throw new Error('Massimo 500 righe per importazione.');
      state.leagueImport={kind,rows,seasonId:state.seasonId,csv};
      output.innerHTML=`<p class="league-import-ok">✓ ${rows.length} ${kind==='classifica'?'squadre':'partite'} valide. Verrà salvata una nuova versione dei dati.</p>`;
      $('#league-import-save').disabled=false;
    }catch(e){state.leagueImport=null;output.textContent=safeError(e);output.className='import-error';$('#league-import-save').disabled=true;}
  }
  async function leagueSave(kind){
    if(!editor()||!state.leagueImport||state.leagueImport.kind!==kind)return;
    let rows;try{rows=leagueParseCsv($('#league-csv-paste').value,kind)}catch(e){toast(safeError(e),true);return;}
    if(state.leagueImport.csv!==$('#league-csv-paste').value||state.leagueImport.seasonId!==state.seasonId||JSON.stringify(rows)!==JSON.stringify(state.leagueImport.rows)){
      leagueValidate(kind);toast('Dati modificati: controlla nuovamente prima del salvataggio.',true);return;
    }
    const importId=new Date().toISOString(),sid=state.seasonId;
    const sheet=kind==='classifica'?'CampionatoClassifica':'CampionatoPartite';
    const values=kind==='classifica'?rows.map(r=>[sid,importId,r.team,r.pg,r.win,r.draw,r.loss,r.gf,r.ga,r.pts]):rows.map(r=>[sid,importId,r.round,r.date,r.home,r.away,r.hg??'',r.ag??'']);
    const ok=await withBusy(()=>writeAtomic([{sheet,rows:values}]));
    if(ok){state.leagueTab=kind==='classifica'?'classifica':'calendario';navigate('league');}
  }
  function leagueDownload(kind){
    const text=kind==='classifica'?'Squadra;PG;V;N;P;GF;GS;Punti\r\nSquadra Esempio;3;2;1;0;8;4;7\r\n':'Giornata;Data;Casa;Trasferta;GolCasa;GolTrasferta\r\n1;2026-10-01;Squadra Casa;Squadra Trasferta;2;1\r\n2;2026-10-08;Squadra Trasferta;Squadra Casa;;\r\n';
    const url=URL.createObjectURL(new Blob(['\ufeff'+text.replaceAll('\\r\\n','\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=el('a',{href:url,download:`expats-fc-campionato-${kind}-modello.csv`});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  // v1.41: FormazioniArchivio risiede esclusivamente nell’archivio privato.
  // I fogli legacy privati conservano le copie precedenti.
  // Le riserve sono tutti i convocati che non sono schierati tra i sette titolari.
  const LEGACY_BENCH_SLOTS=['B1','B2','B3','B4','B5'];
  const FORMATION_MODULES={
    '2-3-1':[
      ['A1','Punta',50,13],['M1','Ala sx',18,42],['M2','Centrocampista',50,42],['M3','Ala dx',82,42],
      ['D1','Difensore sx',32,69],['D2','Difensore dx',68,69],['GK','Portiere',50,91]],
    '3-2-1':[
      ['A1','Punta',50,13],['M1','Ala sx',32,42],['M2','Ala dx',68,42],
      ['D1','Difensore sx',18,69],['D2','Difensore centrale',50,69],['D3','Difensore dx',82,69],['GK','Portiere',50,91]]
  };
  const formationRecords=()=>[...(state.data.formationsArchive||[])]
    .filter(f=>f.seasonId===state.seasonId && (f.matchId||'')===(state.formationMatchId||''))
    .sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))||String(a.name).localeCompare(String(b.name),'it'));
  const formationChoice=()=>{
    if(state.formationNew)return null;
    const forms=formationRecords();
    return forms.find(f=>f.id===state.formationRecordId)||forms[0]||null;
  };
  function formationUnsavedGuard(){
    const dirty=!!state.formationDraft?.dirty;
    return !dirty || window.confirm('Ci sono modifiche non salvate alla formazione. Vuoi davvero abbandonarle?');
  }
  function switchFormation(id){
    if(!formationUnsavedGuard())return false;
    const exists=formationRecords().some(f=>f.id===id);
    if(!exists)return false;
    state.formationRecordId=id;
    state.formationNew=false;
    state.formationDraft=null;
    render();return true;
  }
  function newFormation(){
    if(!canManageFormation()||!formationUnsavedGuard())return;
    state.formationRecordId='';
    state.formationNew=true;
    state.formationDraft=null;
    render();
    document.querySelector('#formation-name')?.focus();
  }
  const eligibleForSlot=(player,slot)=>{
    const raw=rolesText(player.role).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const keeper=rolesOf(player.role).some(x=>/portier/i.test(x))||isKeeper(player);
    if(slot==='GK')return keeper;
    if(/^D/.test(slot))return /difensor|terzin|centrale|libero|mediano/.test(raw);
    if(/^M/.test(slot))return /centrocamp|ala|esterno|mediano|trequart|laterale|jolly/.test(raw);
    if(/^A/.test(slot))return /punt|attacc|trequart|ala|jolly/.test(raw);
    return true;
  };
  function ensureFormationDraft(){
    const saved=formationChoice();
    const key=`${state.formationMatchId||'_stagione'}|${state.formationNew?'NUOVA':saved?.id||'NUOVA'}`;
    if(state.formationDraft?.seasonId===state.seasonId && state.formationDraft.key===key)return state.formationDraft;
    const module=FORMATION_MODULES[saved?.module]?saved.module:'2-3-1';
    const positions=new Set(FORMATION_MODULES[module].map(p=>p[0]));
    const available=playersInSeason(state.seasonId),allowed=new Set(available.map(p=>p.id));
    const slots={},occupied=new Set();
    for(const [position,playerId] of Object.entries(saved?.slots||{})){
      if(positions.has(position)&&allowed.has(playerId)&&!occupied.has(playerId)){
        slots[position]=playerId;occupied.add(playerId);
      }
    }
    // Il formato JSON storico contiene _convocati e, in versioni vecchie, B1-B5.
    const stored=saved?.called||saved?.slots?._convocati;
    const legacy=[...FORMATION_MODULES[module].map(p=>saved?.slots?.[p[0]]),
      ...LEGACY_BENCH_SLOTS.map(slot=>saved?.slots?.[slot])];
    const source=Array.isArray(stored)?[...stored,...legacy]:legacy;
    const called=[...new Set(source.filter(id=>allowed.has(id)))];
    if(!saved && state.formationMatchId){
      const recorded=state.data.lineups.filter(l=>l.matchId===state.formationMatchId&&one(l.called)).map(l=>l.playerId);
      for(const id of recorded)if(allowed.has(id)&&!called.includes(id))called.push(id);
    }
    state.formationDraft={seasonId:state.seasonId,key,module,slots,called,
      name:saved?.name||'',confirmed:!!saved&&called.length>=7,rotation:normalizeRotation(saved?.slots?._rotation),dirty:false};
    return state.formationDraft;
  }
  function formationRequiresEligibility(){const m=state.data.matches.find(m=>m.id===state.formationMatchId);return currentEligibilitySeason(state.seasonId)&&(!m||m.date>=athleteToday());}
  function setFormationCalled(playerId,checked){
    const draft=ensureFormationDraft();
    const valid=playersInSeason(state.seasonId).some(p=>p.id===playerId);
    if(!valid)return;
    const player=playersInSeason(state.seasonId).find(p=>p.id===playerId);
    if(checked&&formationRequiresEligibility()&&automaticStatus(playerId,state.seasonId)&&isUnavailable(player)){toast('Atleta non in regola: aggiorna prima Dati Atleti.',true);render();return;}
    draft.called=checked?[...new Set([...draft.called,playerId])]:draft.called.filter(id=>id!==playerId);
    draft.dirty=true;
    const count=$('#formation-called-count');if(count)count.textContent=String(draft.called.length);
    const confirm=$('#formation-confirm-called');if(confirm)confirm.disabled=draft.called.length<7;
    const notice=$('#formation-called-hint');if(notice)notice.textContent=draft.called.length<7?
      `Seleziona almeno 7 giocatori (ne mancano ${7-draft.called.length}).`:
      `${draft.called.length} convocati: 7 titolari e ${draft.called.length-7} riserve.`;
  }
  function formationCalledAll(selectAll){
    const draft=ensureFormationDraft();
    draft.called=selectAll?playersInSeason(state.seasonId).filter(p=>!isUnavailable(p)).map(p=>p.id):[];
    draft.dirty=true;render();
  }
  function confirmFormationCalled(){
    const draft=ensureFormationDraft();
    if(draft.called.length<7){toast('Seleziona almeno sette convocati.',true);return;}
    const allowed=new Set(draft.called);
    const excluded=Object.entries(draft.slots).filter(([,id])=>!allowed.has(id));
    for(const [slot] of excluded)delete draft.slots[slot];
    draft.confirmed=true;draft.dirty=true;render();
    if(excluded.length)toast(`${excluded.length} giocator${excluded.length===1?'e rimosso':'i rimossi'} dal campo perché non più convocat${excluded.length===1?'o':'i'}.`);
  }
  function openFormationPicker(slot){
    if(!canManageFormation())return;
    const draft=ensureFormationDraft();if(!draft.confirmed)return;
    const found=FORMATION_MODULES[draft.module].find(x=>x[0]===slot);
    if(!found)return;
    const used=new Set(Object.entries(draft.slots).filter(([k])=>k!==slot).map(([,v])=>v).filter(Boolean));
    const roster=playersInSeason(state.seasonId)
      .filter(p=>draft.called.includes(p.id))
      .sort((a,b)=>Number(eligibleForSlot(b,slot))-Number(eligibleForSlot(a,slot)) ||
        Number(isUnavailable(a))-Number(isUnavailable(b)) || name(a).localeCompare(name(b),'it'));
    const current=draft.slots[slot];
    const rows=roster.map(p=>`<button class="formation-choice ${p.id===current?'is-current':''}" data-action="formation-assign" data-slot="${esc(slot)}" data-id="${esc(p.id)}" ${used.has(p.id)?'disabled':''}>
      ${jersey(slot==='GK'?keeperKitNumber(p):p.number,false,slot==='GK')}
      <span><strong>${esc(name(p))}</strong><small>${esc(rolesText(p.role))}${isUnavailable(p)?' · Indisponibile':''}</small></span>
      <span class="formation-choice-hint">${used.has(p.id)?'Già titolare':p.id===current?'Attuale':eligibleForSlot(p,slot)?'Consigliato':'Alternativa'}</span>
    </button>`).join('');
    const body=`<p class="modal-explainer">${esc(found[1])} · Scegli tra i ${draft.called.length} convocati. I ruoli consigliati sono mostrati per primi; puoi comunque assegnare chi preferisci.</p><div class="formation-choice-list">${rows}</div>`;
    modal('Posizione · '+found[1],body,`<button class="btn btn-secondary" data-action="close-modal">Chiudi</button>${current?`<button class="btn btn-danger" data-action="formation-remove" data-slot="${esc(slot)}">Rimuovi dal campo</button>`:''}`,true);
  }
  function formationCalledScreen(draft){
    const players=playersInSeason(state.seasonId).sort((a,b)=>num(a.number)-num(b.number)||name(a).localeCompare(name(b),'it'));
    const checks=players.map(p=>`<label class="formation-call-row ${isUnavailable(p)?'is-unavailable':''}">
      <input type="checkbox" data-formation-called="${esc(p.id)}" ${draft.called.includes(p.id)?'checked':''} ${formationRequiresEligibility()&&automaticStatus(p.id,state.seasonId)&&isUnavailable(p)&&!draft.called.includes(p.id)?'disabled':''}/>
      <span class="formation-call-shirt">${jersey(p.number||'–',false,isKeeper(p))}</span>
      <span class="formation-call-info"><strong>${esc(name(p))}</strong><small>${esc(rolesText(p.role))} · ${esc(statusText(effectiveStatus(p)))}</small></span>
    </label>`).join('');
    return `<section class="panel formation-call-panel"><div class="formation-call-heading"><div><span class="formation-step-label">FASE 1 DI 2</span><h2>Seleziona i convocati</h2><p>Scegli chi è disponibile per questa formazione. Dopo la conferma assegnerai sette titolari: tutti gli altri convocati saranno automaticamente in panchina.</p></div><div class="formation-call-total"><strong id="formation-called-count">${draft.called.length}</strong><span>Convocati</span></div></div>
      <div class="formation-call-tools"><button type="button" class="btn btn-secondary btn-small" data-action="formation-called-all">Seleziona tutti</button><button type="button" class="btn btn-secondary btn-small" data-action="formation-called-clear">Deseleziona tutti</button></div>
      <div class="formation-call-grid">${checks}</div>
      <div class="formation-call-footer"><p id="formation-called-hint">${draft.called.length<7?`Seleziona almeno 7 giocatori (ne mancano ${7-draft.called.length}).`:`${draft.called.length} convocati: 7 titolari e ${draft.called.length-7} riserve.`}</p><button id="formation-confirm-called" class="btn btn-primary" data-action="formation-confirm-called" ${draft.called.length<7?'disabled':''}>Conferma convocati · Vai al campo</button></div></section>`;
  }

  // Proposta tattica derivata dalla formazione, mai scritta nelle distinte.
  // Le sostituzioni sono simultanee a ogni finestra: una riserva appena uscita
  // non può rientrare nella medesima finestra. Ruoli compatibili obbligatori.
  function buildFormationRotation(draft,roster,settings,unavailable){
    const positions=FORMATION_MODULES[draft.module]||[];
    const byId=new Map(roster.map(p=>[p.id,p]));
    const called=[...new Set(draft.called)].filter(id=>byId.has(id));
    const starting=positions.map(([slot])=>draft.slots[slot]);
    if(positions.length!==7||starting.some(id=>!id||!called.includes(id))||new Set(starting).size!==7)return {ready:false,reason:'Assegna tutti e sette i titolari per generare il piano.'};
    const half=[20,25,30,35].includes(settings.half)?settings.half:25;
    const interval=[5,10,15].includes(settings.interval)?settings.interval:10;
    const maxChanges=[1,2,3,4,5,6].includes(settings.maxChanges)?settings.maxChanges:3;
    const duration=half*2;
    const boundaries=[0,half,duration];
    for(let start of [0,half])for(let t=start+interval;t<start+half;t+=interval)boundaries.push(t);
    const times=[...new Set(boundaries)].sort((a,b)=>a-b);
    const field=Object.fromEntries(positions.map(([slot],i)=>[slot,starting[i]]));
    const minutes=new Map(called.map(id=>[id,0]));
    const waves=[];
    // Bitmask DP: migliore combinazione tra tutti i cambi compatibili,
    // senza duplicare giocatori/posizioni e con limite di cambi per finestra.
    const countBits=n=>{let c=0;while(n){n&=n-1;c++;}return c;};
    for(let k=0;k<times.length-1;k++){
      const time=times[k],span=times[k+1]-time;
      if(k>0){
        const occupied=new Set(Object.values(field));
        const bench=called.filter(id=>!occupied.has(id)&&!unavailable(byId.get(id)));
        let best=new Map([[0,{score:0,changes:[]}]]);
        for(const incoming of bench){
          const next=new Map(best);
          for(const [mask,partial] of best){
            if(countBits(mask)>=maxChanges)continue;
            positions.forEach(([slot,role],j)=>{
              if(mask&(1<<j))return;
              const outgoing=field[slot],player=byId.get(incoming);
              if(!eligibleForSlot(player,slot))return;
              const gap=minutes.get(outgoing)-minutes.get(incoming);
              // Riduzione della disparità dei minuti nel prossimo intervallo.
              // Favorisce una riserva mai impiegata a parità di beneficio.
              if(gap<=0&&!unavailable(byId.get(outgoing)))return;
              const gain=gap*span+(minutes.get(incoming)===0?0.25:0)+(unavailable(byId.get(outgoing))?1000000:0);
              if(gain<=0)return;
              const newMask=mask|(1<<j),candidate={score:partial.score+gain,changes:[...partial.changes,{slot,role,outgoing,incoming}]};
              if(!next.has(newMask)||candidate.score>next.get(newMask).score)next.set(newMask,candidate);
            });
          }
          best=next;
        }
        const selected=[...best.values()].sort((a,b)=>b.score-a.score||a.changes.length-b.changes.length)[0].changes;
        if(selected.length){
          for(const ch of selected)field[ch.slot]=ch.incoming;
          waves.push({minute:time,half:time===half,changes:selected,field:{...field}});
        }
      }
      for(const id of Object.values(field))minutes.set(id,minutes.get(id)+span);
    }
    const totals=called.map(id=>({id,minutes:minutes.get(id),starter:starting.includes(id),unavailable:unavailable(byId.get(id))}));
    return {ready:true,duration,half,interval,maxChanges,waves,totals,starting,initialBench:called.filter(id=>!starting.includes(id)),totalChanges:waves.reduce((n,w)=>n+w.changes.length,0)};
  }

  function normalizeRotation(v){
    const t=v?.settings||{};
    return {settings:{half:[20,25,30,35].includes(t.half)?t.half:25,interval:[5,10,15].includes(t.interval)?t.interval:10,maxChanges:[1,2,3,4,5,6].includes(t.maxChanges)?t.maxChanges:3},changes:Array.isArray(v?.changes)?v.changes.slice(0,250).filter(c=>c&&typeof c.outgoing==='string'&&typeof c.incoming==='string'&&Number.isInteger(c.minute)).map(c=>({minute:c.minute,outgoing:c.outgoing,incoming:c.incoming})):null};
  }
  function simulateRotation(draft,roster,changes,unavailable){
    const positions=FORMATION_MODULES[draft.module]||[],byId=new Map(roster.map(p=>[p.id,p]));
    const called=[...new Set(draft.called)].filter(id=>byId.has(id));
    const starting=positions.map(([slot])=>draft.slots[slot]);
    if(positions.length!==7||starting.some(id=>!id||!called.includes(id))||new Set(starting).size!==7)return {ready:false,reason:'Assegna tutti e sette i titolari.'};
    const half=draft.rotation.settings.half,duration=half*2,field=Object.fromEntries(positions.map(([slot],i)=>[slot,starting[i]])),minutes=new Map(called.map(id=>[id,0]));
    const indexed=changes.map((c,index)=>({...c,index})).sort((a,b)=>a.minute-b.minute||a.index-b.index),errors=[],warnings=[],waves=[];
    const validTime=c=>Number.isInteger(c.minute)&&c.minute>0&&c.minute<duration;
    for(const c of indexed.filter(c=>!validTime(c)))errors.push({...c,reason:'Minuto non valido.'});
    let last=0;
    for(const time of [...new Set(indexed.filter(validTime).map(c=>c.minute))]){
      for(const id of Object.values(field))minutes.set(id,minutes.get(id)+time-last);
      const occupied=new Set(Object.values(field)),usedOut=new Set(),usedIn=new Set(),accepted=[];
      for(const c of indexed.filter(c=>c.minute===time)){
        const pos=positions.find(([s])=>field[s]===c.outgoing),player=byId.get(c.incoming);
        let reason='';
        if(!called.includes(c.outgoing)||!called.includes(c.incoming))reason='Giocatore non convocato.';
        else if(!pos)reason='Il giocatore in uscita non è in campo.';
        else if(occupied.has(c.incoming))reason='Il giocatore in entrata è già in campo.';
        else if(usedOut.has(c.outgoing)||usedIn.has(c.incoming))reason='Giocatore già coinvolto allo stesso minuto.';
        else if(unavailable(player))reason='Giocatore in entrata indisponibile.';
        else if(pos[0]==='GK'&&!eligibleForSlot(player,pos[0]))reason='Per il portiere serve un giocatore compatibile.';
        if(reason){errors.push({...c,reason});continue;}
        if(!eligibleForSlot(player,pos[0]))warnings.push({...c,reason:'Ruolo non abituale.'});
        usedOut.add(c.outgoing);usedIn.add(c.incoming);accepted.push({...c,slot:pos[0],role:pos[1]});
      }
      for(const c of accepted)field[c.slot]=c.incoming;
      if(accepted.length)waves.push({minute:time,half:time===half,changes:accepted,field:{...field}});
      last=time;
    }
    for(const id of Object.values(field))minutes.set(id,minutes.get(id)+duration-last);
    const totals=called.map(id=>({id,minutes:minutes.get(id),starter:starting.includes(id),unavailable:unavailable(byId.get(id))}));
    return {ready:true,duration,half,waves,totals,starting,initialBench:called.filter(id=>!starting.includes(id)),totalChanges:waves.reduce((n,w)=>n+w.changes.length,0),errors,warnings};
  }
  const rotationUnavailable=p=>!p||isUnavailable(p,state.seasonId);
  function rotationChanges(draft,roster){
    if(draft.rotation.changes!==null)return draft.rotation.changes.map(c=>({...c}));
    const auto=buildFormationRotation(draft,roster,draft.rotation.settings,rotationUnavailable);
    return auto.ready?auto.waves.flatMap(w=>w.changes.map(c=>({minute:w.minute,outgoing:c.outgoing,incoming:c.incoming}))):[];
  }
  const rotationPlan=(draft,roster)=>simulateRotation(draft,roster,rotationChanges(draft,roster),rotationUnavailable);
  function rotationEditor(index=-1){
    const draft=ensureFormationDraft(),roster=playersInSeason(state.seasonId),plan=rotationPlan(draft,roster);
    if(!plan.ready){toast(plan.reason,true);return;}
    const changes=rotationChanges(draft,roster),old=changes[index],minute=old?.minute??Math.min(draft.rotation.settings.interval,plan.duration-1);
    const options=draft.called.map(id=>roster.find(p=>p.id===id)).filter(Boolean).sort((a,b)=>name(a).localeCompare(name(b),'it'));
    const select=(id,label,selected)=>'<label class="formation-rotation-control"><span>'+label+'</span><select id="'+id+'" class="form-control"><option value="">Seleziona giocatore</option>'+options.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===selected?'selected':'')+'>'+esc(name(p))+' · '+esc(rolesText(p.role))+'</option>').join('')+'</select></label>';
    modal(old?'Modifica sostituzione':'Aggiungi sostituzione','<div class="formation-rotation-controls"><label class="formation-rotation-control"><span>Minuto di gioco</span><input id="rotation-edit-minute" class="form-control" type="number" min="1" max="'+(plan.duration-1)+'" step="1" value="'+minute+'"></label>'+select('rotation-edit-in','Entra',old?.incoming)+select('rotation-edit-out','Esce',old?.outgoing)+'</div><p class="notice">Il giocatore in uscita deve essere in campo; quello in entrata in panchina al minuto scelto.</p>','<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="rotation-save-change" data-index="'+index+'">Conferma cambio</button>');
  }
  function rotationSaveChange(index){
    const draft=ensureFormationDraft(),roster=playersInSeason(state.seasonId),changes=rotationChanges(draft,roster);
    const minute=Number($('#rotation-edit-minute')?.value),outgoing=$('#rotation-edit-out')?.value,incoming=$('#rotation-edit-in')?.value;
    if(!Number.isInteger(minute)||minute<1||minute>=draft.rotation.settings.half*2||!outgoing||!incoming||outgoing===incoming){toast('Indica minuto e due giocatori diversi.',true);return;}
    const change={minute,outgoing,incoming};
    if(index>=0&&index<changes.length)changes[index]=change;else{if(changes.length>=250){toast('Limite di 250 cambi raggiunto.',true);return;}index=changes.length;changes.push(change);}
    const plan=simulateRotation(draft,roster,changes,rotationUnavailable),error=plan.errors?.find(e=>e.index===index);
    if(!plan.ready||error){toast(error?.reason||plan.reason,true);return;}
    draft.rotation.changes=changes;draft.dirty=true;closeModal();render();
    if(plan.errors.length)toast('Cambio aggiornato. Correggi i cambi successivi evidenziati.',true);
  }
  function rotationCommand(action,index){
    const draft=ensureFormationDraft(),roster=playersInSeason(state.seasonId);
    if(action==='auto'){
      if(draft.rotation.changes!==null&&!window.confirm('Sostituire il piano manuale con una nuova proposta automatica?'))return;
      draft.rotation.changes=null;
    }else if(action==='clear'){
      if(!window.confirm('Eliminare tutte le sostituzioni pianificate?'))return;
      draft.rotation.changes=[];
    }else if(action==='remove'){
      const changes=rotationChanges(draft,roster);if(index<0||index>=changes.length)return;
      changes.splice(index,1);draft.rotation.changes=changes;
    }
    draft.dirty=true;render();
  }
  function renderFormationRotation(draft,roster){
    const settings=draft.rotation.settings;
    const plan=rotationPlan(draft,roster);
    const select=(key,label,values)=>'<label class="formation-rotation-control"><span>'+label+'</span><select class="form-control" data-rotation-setting="'+key+'">'+values.map(([value,text])=>'<option value="'+value+'" '+(settings[key]===value?'selected':'')+'>'+text+'</option>').join('')+'</select></label>';
    const controls='<div class="formation-rotation-controls">'+select('half','Durata per tempo',[[20,'20 minuti'],[25,'25 minuti'],[30,'30 minuti'],[35,'35 minuti']])+select('interval','Finestra cambi',[[5,'Ogni 5 minuti'],[10,'Ogni 10 minuti'],[15,'Ogni 15 minuti']])+select('maxChanges','Max cambi per finestra',[[1,'1'],[2,'2'],[3,'3'],[4,'4'],[5,'5'],[6,'6']])+'</div>';
    const byId=new Map(roster.map(p=>[p.id,p]));
    const player=(id,slot)=>{const p=byId.get(id);return p?'<span class="rotation-player">'+jersey(slot==='GK'?keeperKitNumber(p):p.number,false,slot==='GK')+'<strong>'+esc(name(p))+'</strong></span>':'—';};
    const tools=plan.ready?'<div class="rotation-editor-tools"><span class="chip '+(draft.rotation.changes===null?'neutral':'success')+'">'+(draft.rotation.changes===null?'Proposta automatica':'Piano personalizzato')+'</span><button class="btn btn-primary btn-small" data-action="rotation-add">＋ Aggiungi cambio</button><button class="btn btn-secondary btn-small" data-action="rotation-auto">↻ Rigenera proposta</button><button class="btn btn-secondary btn-small" data-action="rotation-clear">Svuota piano</button><button class="btn btn-primary btn-small" data-action="save-formation">Salva formazione e cambi</button><button class="btn btn-secondary btn-small" data-action="formation-print-a4">⎙ Stampa A4</button></div>':'';
    const editButtons=index=>'<div class="rotation-change-actions"><button class="btn btn-secondary btn-small" data-action="rotation-edit" data-index="'+index+'">Modifica</button><button class="btn btn-danger btn-small" data-action="rotation-remove" data-index="'+index+'">Elimina</button></div>';
    let body='';
    if(!plan.ready)body='<p class="notice">'+esc(plan.reason)+'</p>';
    else{
      const noMinutes=plan.totals.filter(p=>p.minutes===0);
      const startersUnavailable=plan.totals.filter(p=>p.starter&&p.unavailable);
      const rows=plan.waves.map(w=>'<div class="rotation-wave"><div class="rotation-wave-time"><strong>'+w.minute+'′</strong><small>'+(w.half?'Intervallo':w.minute<plan.half?'1° tempo':'2° tempo')+'</small></div><div class="rotation-wave-changes">'+w.changes.map(c=>'<div class="rotation-change"><span class="rotation-role">'+esc(c.role)+'</span><div class="rotation-in"><small>ENTRA</small>'+player(c.incoming,c.slot)+'</div><span class="rotation-arrow" aria-hidden="true">←</span><div class="rotation-out"><small>ESCE</small>'+player(c.outgoing,c.slot)+'</div>'+editButtons(c.index)+'</div>').join('')+'</div></div>').join('');
      const minutes=plan.totals.slice().sort((a,b)=>b.minutes-a.minutes||name(byId.get(a.id)).localeCompare(name(byId.get(b.id)),'it')).map(r=>'<div class="rotation-minutes-row"><span>'+esc(name(byId.get(r.id)))+'<small>'+(r.starter?'Titolare':'Riserva')+(r.unavailable?' · Indisponibile':'')+'</small></span><div class="rotation-minutes-track" role="meter" aria-label="Minuti stimati" aria-valuenow="'+r.minutes+'" aria-valuemin="0" aria-valuemax="'+plan.duration+'"><i style="width:'+(r.minutes/plan.duration*100)+'%"></i></div><strong>'+r.minutes+'′</strong></div>').join('');
      body='<div class="rotation-summary"><span class="chip neutral">'+plan.duration+' minuti</span><span class="chip neutral">'+plan.initialBench.length+' riserve</span><span class="chip neutral">'+plan.totalChanges+' cambi pianificati</span><span class="chip neutral">'+plan.totals.filter(x=>x.minutes>0).length+'/'+plan.totals.length+' impiegati</span></div>'+
        (startersUnavailable.length?'<p class="import-error">Titolari indisponibili: '+esc(startersUnavailable.map(x=>name(byId.get(x.id))).join(', '))+'. Correggi la formazione prima della partita.</p>':'')+
        (rows?'<div class="rotation-timeline">'+rows+'</div>':'<p class="notice">'+(plan.initialBench.length?'Nessun cambio compatibile consigliato con queste impostazioni.':'Nessuna riserva disponibile per effettuare cambi.')+'</p>')+
        (plan.errors?.length?'<div class="rotation-invalid"><h3>Cambi da correggere</h3>'+plan.errors.map(c=>'<div><strong>'+c.minute+'′ · '+'Entra: '+esc(byId.has(c.incoming)?name(byId.get(c.incoming)):c.incoming)+' · Esce: '+esc(byId.has(c.outgoing)?name(byId.get(c.outgoing)):c.outgoing)+'</strong><p class="notice">'+esc(c.reason)+'</p>'+editButtons(c.index)+'</div>').join('')+'</div>':'')+
        (plan.warnings?.length?'<p class="notice rotation-warning">'+plan.warnings.length+' cambi in ruoli non abituali, scelti manualmente.</p>':'')+
        (noMinutes.length?'<p class="notice rotation-warning">Senza minuti stimati: '+esc(noMinutes.map(x=>name(byId.get(x.id))).join(', '))+'. Verifica i ruoli, le disponibilità o aumenta le finestre di cambio.</p>':'')+
        '<h3 class="panel-title rotation-minutes-heading">Minutaggio previsto</h3><div class="rotation-minutes-list">'+minutes+'</div>';
    }
    return '<section class="panel formation-rotation-panel mt-20"><div class="panel-heading"><div><h2 class="panel-title">Proposta di sostituzioni</h2><p class="notice">Modifica la proposta automatica oppure crea il tuo piano: scegli minuto, giocatore in uscita e in entrata. Il minutaggio si aggiorna a ogni modifica.</p></div></div>'+controls+tools+body+'<p class="notice">Ipotesi di cambi volanti con possibilità di rientro; verifica il regolamento della competizione. Adatta il piano a risultato, stanchezza e infortuni. Il piano personalizzato si salva insieme alla formazione; non modifica le presenze ufficiali. Frequenza e numero massimo di cambi si applicano solo alla proposta automatica. I cambi manuali rimangono modificabili anche dopo aver cambiato i titolari.</p></section>';
  }

  // Scheda di stampa indipendente dai controlli dell'app: nessun dato viene modificato.
  function formationPrintMarkup(draft,roster,plan,context){
    const byId=new Map(roster.map(p=>[p.id,p]));
    const positions=FORMATION_MODULES[draft.module];
    const label=(id,slot)=>{const p=byId.get(id);if(!p)return '—';const number=slot==='GK'?keeperKitNumber(p):p.number;return (number!==null&&number!==undefined&&number!==''?'<b class="fp-number">'+esc(number)+'</b> ':'')+esc(name(p));};
    const field=positions.map(([slot,role,x,y])=>'<div class="fp-position" style="left:'+x+'%;top:'+y+'%"><strong>'+label(draft.slots[slot],slot)+'</strong><small>'+esc(role)+'</small></div>').join('');
    const bench=plan.initialBench.map(id=>'<li>'+label(id,isKeeper(byId.get(id))?'GK':'')+'<small>'+esc(rolesText(byId.get(id).role))+'</small></li>').join('');
    const changes=plan.waves.flatMap(w=>w.changes.map((c,i)=>'<tr><td>'+(i===0?'<b>'+w.minute+'′</b>'+(w.half?' · Int.':''):'')+'</td><td>'+label(c.incoming,c.slot)+'</td><td>'+label(c.outgoing,c.slot)+'</td><td>'+esc(c.role)+'</td></tr>')).join('');
    const totals=plan.totals.slice().sort((a,b)=>b.minutes-a.minutes||name(byId.get(a.id)).localeCompare(name(byId.get(b.id)),'it')).map(r=>'<div>'+esc(name(byId.get(r.id)))+' <b>'+r.minutes+'′</b></div>').join('');
    return '<article class="fp-sheet"><header class="fp-header"><div><h1>EXPATS F.C. · Formazione</h1><p>'+esc(context.season)+' · '+esc(draft.name||'Formazione senza nome')+(context.match?' · '+esc(context.match):'')+'</p></div><div class="fp-meta"><b>'+esc(draft.module)+'</b><br>'+plan.duration+' min · '+plan.totals.length+' convocati'+(draft.dirty?'<br>Bozza non salvata':'')+'</div></header>'+
      '<section class="fp-top"><div class="fp-pitch"><div class="fp-pitch-inner"></div><div class="fp-midline"></div><div class="fp-circle"></div><div class="fp-area fp-area-top"></div><div class="fp-area fp-area-bottom"></div>'+field+'</div><aside class="fp-bench"><h2>Riserve ('+plan.initialBench.length+')</h2><ul class="'+(plan.initialBench.length>9?'fp-bench-dense':'')+'">'+(bench||'<li>Nessuna riserva</li>')+'</ul></aside></section>'+
      '<h2>Proposta di sostituzioni · '+plan.totalChanges+' cambi</h2><table class="fp-changes"><thead><tr><th>Min.</th><th>ENTRA</th><th>ESCE</th><th>Posizione</th></tr></thead><tbody>'+(changes||'<tr><td colspan="4">Nessun cambio pianificato</td></tr>')+'</tbody></table>'+
      '<h2>Minutaggio previsto</h2><div class="fp-minutes">'+totals+'</div>'+
      (plan.warnings.length?'<p class="fp-note">Attenzione: '+plan.warnings.length+' cambi in ruoli non abituali.</p>':'')+
      '<p class="fp-note">Piano indicativo · Cambi volanti con rientro · '+esc(VERSION)+'</p></article>';
  }
  function printFormationA4(){
    if(!canManageFormation())return;
    const draft=ensureFormationDraft(),roster=playersInSeason(state.seasonId),plan=rotationPlan(draft,roster);
    if(!plan.ready){toast(plan.reason,true);return;}
    if(plan.errors.length){toast('Correggi i cambi non validi prima di stampare.',true);return;}
    const match=seasonMatches(state.seasonId).find(m=>m.id===state.formationMatchId);
    const context={season:activeSeason().name,match:match?localeDate(match.date)+' · '+match.opponent:''};
    document.querySelector('#formation-print-root')?.remove();
    const root=document.createElement('div');root.id='formation-print-root';root.innerHTML=formationPrintMarkup(draft,roster,plan,context);
    document.body.append(root);
    const sheet=root.querySelector('.fp-sheet');
    // 190 × 277 mm utili in A4 verticale con margini di 10 mm.
    // 274 mm lascia un piccolo margine di sicurezza contro gli arrotondamenti.
    const height=sheet.getBoundingClientRect().height,limit=274*96/25.4;
    const scale=Math.min(1,limit/Math.max(1,height));
    sheet.style.zoom=String(scale);
    if(scale<0.7&&!window.confirm('Il piano è molto lungo: per stamparlo su un solo A4 il testo sarà piccolo. Continuare?')){root.remove();return;}
    document.body.classList.add('formation-printing');
    const cleanup=()=>{root.remove();document.body.classList.remove('formation-printing');};
    window.addEventListener('afterprint',cleanup,{once:true});
    try{window.print();}catch(e){window.removeEventListener('afterprint',cleanup);cleanup();toast('Stampa non riuscita: '+safeError(e),true);}
  }
  function renderFormation(){
    if(!canManageFormation())return intro('ACCESSO RISERVATO','Formazione','Accedi con il tuo account amministratore.');
    if(!state.formationReady)return intro('AREA RISERVATA','Formazione','Archivio privato delle formazioni.')+`<section class="panel"><p>${esc(state.formationError||'Caricamento archivio privato. Se non configurato, esegui aggiornaDatabaseV141() e imposta formationsSpreadsheetId.')}</p><button class="btn btn-secondary" data-action="formation-refresh">↻ Riprova</button></section>`;
    const draft=ensureFormationDraft(),positions=FORMATION_MODULES[draft.module];
    const roster=playersInSeason(state.seasonId).sort((a,b)=>num(a.number)-num(b.number)||name(a).localeCompare(name(b),'it'));
    const matches=seasonMatches(state.seasonId),current=state.formationMatchId;
    const matchOptions=matches.map(m=>`<option value="${esc(m.id)}" ${current===m.id?'selected':''}>${esc(localeDate(m.date))} · ${m.venue==='T'?'@ ':'vs '}${esc(m.opponent)}</option>`).join('');
    const selectedMatch=matches.find(m=>m.id===current),saved=formationChoice();
    const filledPositions=positions.filter(p=>draft.slots[p[0]]).length;
    const availableFormations=formationRecords();
    const chosenId=saved?.id||'';
    const formationOptions=availableFormations.map(f=>`<option value="${esc(f.id)}" ${chosenId===f.id?'selected':''}>${esc(f.name)}</option>`).join('');
    const newLabel=state.formationNew||!saved;
    const toolbar=`<section class="formation-toolbar panel formation-toolbar-v138">
      <div class="formation-controls"><label for="formation-module">Modulo</label><select id="formation-module" class="form-control"><option value="2-3-1" ${draft.module==='2-3-1'?'selected':''}>2-3-1</option><option value="3-2-1" ${draft.module==='3-2-1'?'selected':''}>3-2-1</option></select></div>
      <div class="formation-controls formation-match-picker"><label for="formation-match">Associa alla partita</label><select id="formation-match" class="form-control"><option value="" ${!current?'selected':''}>Formazioni della stagione</option>${matchOptions}</select></div>
      <div class="formation-archive-bar">
        <div class="formation-controls formation-archive-picker"><label for="formation-record">Formazioni salvate (${availableFormations.length})</label><select id="formation-record" class="form-control" ${!availableFormations.length?'disabled':''}><option value="" ${newLabel?'selected':''}>${availableFormations.length?'Nuova formazione non salvata':'Nessuna formazione salvata'}</option>${formationOptions}</select></div>
        <button type="button" class="btn btn-secondary formation-new-button" data-action="formation-new">＋ Nuova formazione</button>
        <div class="formation-controls formation-name-wrap"><label for="formation-name">Nome formazione</label><input id="formation-name" type="text" class="form-control" maxlength="80" autocomplete="off" placeholder="Es. Titolare, Offensiva, Difensiva" value="${esc(draft.name)}"></div>
      </div>
      ${draft.confirmed?`<div class="formation-meta"><span class="chip neutral">${draft.called.length} convocati · ${filledPositions}/7 titolari · ${draft.called.length-filledPositions} riserve</span><span class="formation-save-status">${draft.dirty?'Modifiche non salvate':saved?`Salvata: ${esc(saved.updatedAt||'—')}`:'Nuova formazione'}</span></div><button type="button" class="btn btn-secondary" data-action="formation-edit-called">✓ Convocati</button><button type="button" class="btn btn-primary" data-action="save-formation" ${positions.every(p=>draft.slots[p[0]])?'':'disabled'}>${newLabel?'Salva nuova formazione':'Salva modifiche'}</button>`:`<span class="formation-step-label">FASE 1 · CONVOCATI</span>`}</section>`;
    const heading=intro('AREA TECNICA · SOLO AMMINISTRATORE','Formazione',`Calcio a 7 · ${activeSeason().name}`)+banner()+toolbar+
      (selectedMatch?`<p class="formation-linked-match">Formazione abbinata a <strong>${esc(fixture(selectedMatch).home)} vs ${esc(fixture(selectedMatch).away)}</strong> · ${localeDate(selectedMatch.date)}</p>`:'');
    if(!draft.confirmed)return heading+formationCalledScreen(draft);
    const selectors=positions.map(([slot,role,x,y])=>{
      const p=roster.find(p=>p.id===draft.slots[slot]);
      return `<button type="button" class="formation-position formation-position-v131" style="--x:${x}%;--y:${y}%" data-action="formation-pick" data-slot="${esc(slot)}" aria-label="${esc(role)}: ${p?`cambia ${name(p)}`:'assegna un giocatore'}">
        <span class="formation-player-shirt">${jersey(p?(slot==='GK'?keeperKitNumber(p):p.number):'–',false,slot==='GK')}</span>
        <span class="formation-selected-name">${p?esc(name(p)):'Tocca per assegnare'}</span>
        <span class="formation-position-label">${esc(role)}</span></button>`;
    }).join('');
    const starters=new Set(positions.map(p=>draft.slots[p[0]]).filter(Boolean));
    const bench=draft.called.filter(id=>!starters.has(id)).map((id,i)=>{
      const p=roster.find(x=>x.id===id);if(!p)return '';
      return `<div class="formation-bench-slot formation-bench-auto"><span class="bench-shirt">${jersey(isKeeper(p)?keeperKitNumber(p):p.number,false,isKeeper(p))}</span><span class="formation-bench-copy"><strong>${esc(name(p))}</strong><small>${esc(rolesText(p.role))}</small></span></div>`;
    }).join('');
    return heading+`<div class="formation-field-frame formation-field-frame-v131"><div class="formation-pitch" role="group" aria-label="Campo calcio a 7"><div class="pitch-midline"></div><div class="pitch-midcircle"></div><div class="pitch-box pitch-box-top"></div><div class="pitch-box pitch-box-bottom"></div><div class="pitch-smallbox pitch-smallbox-top"></div><div class="pitch-smallbox pitch-smallbox-bottom"></div><div class="pitch-goal pitch-goal-top"></div><div class="pitch-goal pitch-goal-bottom"></div>${selectors}</div>
      <aside class="formation-bench-inside" aria-label="Panchina"><h2>🪑 Riserve <span>${draft.called.length-starters.size}</span></h2><p>I convocati non schierati</p><div class="formation-bench-list">${bench||'<p class="formation-bench-empty">Tutti i convocati sono in campo.</p>'}</div></aside></div>`+renderFormationRotation(draft,roster);
  }
  function changeFormationModule(module){
    const draft=ensureFormationDraft();if(!FORMATION_MODULES[module]||draft.module===module)return;
    const positions=new Set(FORMATION_MODULES[module].map(x=>x[0]));
    draft.slots=Object.fromEntries(Object.entries(draft.slots).filter(([slot])=>positions.has(slot)));
    draft.module=module;draft.dirty=true;render();
  }
  function changeFormationPlayer(slot,playerId){
    const draft=ensureFormationDraft();
    if(!draft.confirmed)return;
    if(!FORMATION_MODULES[draft.module].some(r=>r[0]===slot))return;
    if(playerId&&!draft.called.includes(playerId)){toast('Puoi schierare soltanto i convocati.',true);return;}
    if(playerId&&Object.entries(draft.slots).some(([s,id])=>s!==slot&&id===playerId)){
      toast('Giocatore già titolare. Scegli un altro convocato.',true);return;
    }
    if(playerId)draft.slots[slot]=playerId;else delete draft.slots[slot];
    draft.dirty=true;render();
  }
  async function saveFormation(){
    if(!canManageFormation())throw new Error('Solo l’amministratore può salvare la formazione.');
    await requireMatchAdmin();
    if(!state.formationReady||!CFG.formationsSpreadsheetId)throw new Error('Archivio privato formazioni non pronto.');
    const draft=ensureFormationDraft(),positions=FORMATION_MODULES[draft.module].map(p=>p[0]);
    const nameValue=String(document.querySelector('#formation-name')?.value??draft.name).trim().replace(/\s+/g,' ');
    if(!nameValue||nameValue.length>80)throw new Error('Inserisci un nome per la formazione (massimo 80 caratteri).');
    if(!draft.confirmed||draft.called.length<7)throw new Error('Conferma almeno sette convocati prima di salvare.');
    const starters=positions.map(k=>draft.slots[k]);
    if(starters.some(id=>!id)||new Set(starters).size!==7)throw new Error('Assegna sette titolari diversi.');
    const selected=new Set(draft.called),valid=new Set(playersInSeason(state.seasonId).map(p=>p.id));
    const match=state.data.matches.find(m=>m.id===state.formationMatchId);
    if(currentEligibilitySeason(state.seasonId)&&(!match||match.date>=athleteToday())&&playersInSeason(state.seasonId).some(p=>selected.has(p.id)&&automaticStatus(p.id,state.seasonId)&&isUnavailable(p)))throw new Error('Uno o più convocati non sono in regola. Correggi Dati Atleti o rimuovili dai convocati.');
    if(selected.size!==draft.called.length||[...selected].some(id=>!valid.has(id))||starters.some(id=>!selected.has(id)))
      throw new Error('Controlla convocati, titolari e duplicati.');
    if(state.formationMatchId&&!state.data.matches.some(m=>m.id===state.formationMatchId&&m.seasonId===state.seasonId))
      throw new Error('La partita associata non è presente nella stagione selezionata.');
    const prev=formationChoice();
    if(formationRecords().some(f=>f.id!==prev?.id&&f.name.toLocaleLowerCase('it')===nameValue.toLocaleLowerCase('it')))
      throw new Error('Esiste già una formazione con questo nome nella stagione/partita selezionata.');
    const now=new Date().toISOString();
    const slots=Object.fromEntries(positions.map(k=>[k,draft.slots[k]]));
    slots._convocati=[...draft.called];
    const rotation=rotationPlan(draft,playersInSeason(state.seasonId));
    if(draft.rotation.changes!==null&&(!rotation.ready||rotation.errors?.length))throw new Error('Correggi o elimina i cambi non validi prima di salvare la formazione.');
    slots._rotation=normalizeRotation(draft.rotation);
    const id=prev?.id||uid('form');
    const values=[id,state.seasonId,state.formationMatchId||'',nameValue,draft.module,JSON.stringify(slots),now];
    // Aggiorna soltanto la formazione selezionata; per Nuova formazione crea sempre una riga con ID nuovo.
    const success=await withBusy(async()=>{
      const fresh=await readFormationArchive();
      if(prev && JSON.stringify(fresh.find(f=>f.id===prev.id))!==JSON.stringify(prev))throw new Error('Formazione modificata altrove. Aggiorna e riprova.');
      if(fresh.some(f=>f.id!==prev?.id&&f.seasonId===state.seasonId&&f.matchId===(state.formationMatchId||'')&&f.name.toLocaleLowerCase('it')===nameValue.toLocaleLowerCase('it')))throw new Error('Nome già presente. Aggiorna e riprova.');
      const range=encodeURIComponent(prev?`'FormazioniArchivio'!A${prev._row}:G${prev._row}`:"'FormazioniArchivio'!A:G");
      await googleAPI(`/values/${range}${prev?'':':append'}?valueInputOption=RAW${prev?'':'&insertDataOption=INSERT_ROWS'}`,{spreadsheetId:CFG.formationsSpreadsheetId,method:prev?'PUT':'POST',body:JSON.stringify({values:[values]})});
    });
    if(success){
      state.formationRecordId=id;state.formationNew=false;state.formationDraft=null;
      render();toast('Formazione “'+nameValue+'” salvata, senza sovrascrivere le altre.');
    }
  }
  function resetFormation(){state.formationDraft=null;render();}

  function renderSeasons() {
    const seasons=[...state.data.seasons].sort((a,b)=>String(b.start||b.name).localeCompare(String(a.start||a.name)));
    return intro('ALBO STAGIONALE','Archivio stagioni','Ogni stagione conserva statistiche e risultati separati.',`<button class="btn btn-primary only-editor" data-action="new-season">＋ Nuova stagione</button>`)+banner()+
      `<div class="season-grid">${seasons.map(s=>{const t=seasonTotals(s.id);return `<div class="season-card"><div class="eyebrow">STAGIONE</div><h3>${esc(s.name)}</h3><p>${s.start?localeDate(s.start):'Inizio da definire'} ${s.end?`— ${localeDate(s.end)}`:''}</p><div class="mini-summary"><div><strong>${t.matches}</strong><span>Partite</span></div><div><strong>${t.goals}</strong><span>Gol singoli</span></div><div><strong>${t.assists}</strong><span>Assist</span></div></div><div class="season-bottom mt-20"><span class="chip ${s.id===state.seasonId?'success':'neutral'}">${s.id===state.seasonId?'Selezionata':'Archiviata'}</span><div class="season-card-buttons"><button class="btn btn-secondary btn-small only-editor" data-action="edit-season" data-id="${esc(s.id)}">Modifica</button><button class="btn btn-secondary btn-small" data-season="${esc(s.id)}">Visualizza</button></div></div></div>`}).join('')}</div><p class="notice mt-20">Il numero di stagioni conta i tesseramenti e le partecipazioni documentate. Modifica un giocatore per scegliere le sue stagioni; maglia, ruolo e stato sono propri di ogni stagione, anche quando visualizzi anni precedenti.</p>`;
  }

  /* ANALYTICS v1.36 — sole statistiche aggregate, senza cookie/identificativi di tracciamento.
   * Gli eventi transitano verso Apps Script, che incrementa un contatore orario,
   * senza conservare una riga per visita o identificatori di singoli visitatori.
   */
  const ANALYTICS_PAGES={dashboard:'Panoramica',players:'Rosa giocatori',matches:'Partite e risultati',
    rankings:'Statistiche',league:'Campionato',seasons:'Storico stagioni'};
  const ANALYTICS_PUBLIC_PAGES=['dashboard','players','matches','rankings','league-classifica','league-risultati','seasons'];
  const analyticsEnabled=()=>/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(String(CFG.analyticsWebAppUrl||'').trim());
  function analyticsPrivacyDialog(){
    modal('Privacy e statistiche',
      `<p class="form-guide">Per conoscere quali sezioni dell’app Expats F.C. sono più utilizzate, contiamo le visualizzazioni in forma aggregata per giorno, ora, sezione, stagione e categoria di dispositivo (smartphone, tablet o computer).</p>`+
      `<p class="form-guide">Non utilizziamo cookie o altri identificatori per queste statistiche, non creiamo profili di navigazione e non salviamo nel nostro archivio indirizzi IP, nomi, email, identificativi di sessione o elenchi di singole visite. Non misuriamo gli utenti unici. I conteggi sono conservati in un foglio Google privato dell’amministratore per un massimo di 90 giorni. Il servizio di infrastruttura può trattare dati tecnici necessari al trasporto delle richieste secondo le proprie condizioni.</p>`+
      `<p class="form-guide">Il sistema è usato soltanto per migliorare questa applicazione. Per informazioni sul trattamento: ${esc(CFG.adminEmail||'amministratore Expats F.C.')}.</p>`,
      `<button class="btn btn-secondary" data-action="close-modal">Chiudi</button>`);
  }
  function analyticsDevice(){
    const ua=navigator.userAgent||'';
    return /iPad|Tablet|Android(?!.*Mobile)/i.test(ua)?'Tablet':/Android|iPhone|iPod|Mobile/i.test(ua)?'Smartphone':'Computer';
  }
  let lastAnalyticsPage='',lastAnalyticsAt=0;
  function analyticsTrackPage(){
    if(!analyticsEnabled()||(CFG.spreadsheetId&&state.source!=='drive'))return;
    const page=state.view==='league'?(state.leagueTab==='classifica'?'league-classifica':'league-risultati'):state.view;
    if(!ANALYTICS_PUBLIC_PAGES.includes(page))return;
    const now=Date.now();if(page===lastAnalyticsPage&&now-lastAnalyticsAt<3000)return;
    lastAnalyticsPage=page;lastAnalyticsAt=now;
    const payload=JSON.stringify({action:'aggregate_view_v141',page,device:analyticsDevice(),season:String(activeSeason()?.name||'').slice(0,25)});
    try{
      const blob=new Blob([payload],{type:'text/plain;charset=UTF-8'});
      if(navigator.sendBeacon&&navigator.sendBeacon(CFG.analyticsWebAppUrl,blob))return;
    }catch(_){}
    fetch(CFG.analyticsWebAppUrl,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:payload,keepalive:true}).catch(()=>{});
  }
  async function loadAnalytics(){
    if(!canManageFormation())return;
    if(!CFG.analyticsSpreadsheetId||CFG.analyticsSpreadsheetId===CFG.spreadsheetId){state.analyticsError='Completa analyticsSpreadsheetId nel config.js dopo la migrazione v1.36.';state.analyticsRows=null;render();return;}
    if(state.analyticsLoading)return;
    state.analyticsLoading=true;state.analyticsError='';const token=state.token;render();
    try{
      const res=await googleAPI(`/values/${encodeURIComponent("'Aggregati'!A:F")}?valueRenderOption=FORMATTED_VALUE`,{spreadsheetId:CFG.analyticsSpreadsheetId});
      if(token!==state.token||!canManageFormation())return;
      const rows=res.values||[];
      if((rows[0]||[]).slice(0,6).join('|')!=='Giorno|Ora|Sezione|Stagione|Dispositivo|Visualizzazioni')throw new Error('Archivio analytics non aggiornato. Esegui aggiornaDatabaseV136() e pubblica una nuova versione della Web App.');
      state.analyticsRows=rows.slice(1).filter(r=>r[0]&&r[2]).map(r=>({day:padDate(r[0]),hour:String(r[1]??'').padStart(2,'0'),page:String(r[2]),season:String(r[3]||''),device:String(r[4]||''),count:Math.max(0,Number(r[5])||0)}));
    }catch(e){state.analyticsRows=null;state.analyticsError=safeError(e);}
    finally{state.analyticsLoading=false;render();}
  }
  function analyticsFilteredRows(){
    const cut=new Date();cut.setHours(0,0,0,0);cut.setDate(cut.getDate()-state.analyticsDays+1);
    const threshold=[cut.getFullYear(),String(cut.getMonth()+1).padStart(2,'0'),String(cut.getDate()).padStart(2,'0')].join('-');
    return (state.analyticsRows||[]).filter(r=>r.day>=threshold);
  }
  function analyticsLabel(key){
    if(key==='league-classifica')return 'Campionato · Classifica';
    if(key==='league-risultati')return 'Campionato · Risultati';
    return ANALYTICS_PAGES[key]||key;
  }
  function analyticsBar(label,count,max){
    return `<div class="analytics-bar-row"><span>${esc(label)}</span><div class="analytics-bar-track"><i style="width:${Math.max(0,100*count/Math.max(1,max))}%"></i></div><strong>${count}</strong></div>`;
  }
  function renderAnalytics(){
    if(!canManageFormation())return '';
    let head=intro('AMMINISTRAZIONE','Statistiche accessi','Conteggi aggregati di consultazione senza identificare i visitatori.',`<button type="button" class="btn btn-secondary" data-action="analytics-refresh">↻ Aggiorna</button><button type="button" class="btn btn-secondary" data-action="analytics-export">↓ Esporta CSV</button>`);
    if(!analyticsEnabled()||!CFG.analyticsSpreadsheetId)return head+`<div class="panel"><h2 class="panel-title">Attivazione necessaria</h2><p class="form-guide">Esegui <strong>aggiornaDatabaseV136()</strong> in Apps Script, aggiorna la distribuzione Web App alla nuova versione e conserva <code>analyticsSpreadsheetId</code> e <code>analyticsWebAppUrl</code> del config.js.</p></div>`;
    if(state.analyticsLoading)return head+`<div class="panel">Caricamento statistiche…</div>`;
    if(state.analyticsError)return head+`<div class="panel"><p class="import-error">${esc(state.analyticsError)}</p><p class="form-guide">Il foglio Analytics deve essere privato e accessibile al tuo account Google amministratore.</p></div>`;
    if(!state.analyticsRows)return head+`<div class="panel"><p class="form-guide">Premi <strong>Aggiorna</strong> per leggere i conteggi aggregati dal foglio privato.</p></div>`;
    const rows=analyticsFilteredRows();
    const pageCount=new Map(),hourCount=new Map(),dayCount=new Map(),deviceCount=new Map();
    let total=0;
    for(const r of rows){
      total+=r.count;
      for(const [map,k] of [[pageCount,r.page],[hourCount,r.hour],[dayCount,r.day],[deviceCount,r.device]])map.set(k,(map.get(k)||0)+r.count);
    }
    const bestPages=[...pageCount.entries()].sort((a,b)=>b[1]-a[1]);
    const bestHours=[...hourCount.entries()].sort((a,b)=>Number(a[0])-Number(b[0]));
    const devices=[...deviceCount.entries()].sort((a,b)=>b[1]-a[1]);
    const cards=[['VISUALIZZAZIONI',total],['MEDIA / GIORNO',(total/state.analyticsDays).toFixed(1).replace('.',',')],['GIORNI CON VISITE',dayCount.size],['SEZIONI VISITATE',pageCount.size]];
    head+=`<div class="analytics-period">${[7,30,90].map(n=>`<button class="btn ${state.analyticsDays===n?'btn-primary':'btn-secondary'} btn-small" data-action="analytics-days" data-days="${n}">${n} giorni</button>`).join('')}</div>`;
    head+=`<div class="analytics-kpis">${cards.map(([label,val])=>`<div class="analytics-kpi"><small>${label}</small><strong>${val}</strong></div>`).join('')}</div>`;
    head+=`<div class="analytics-panels"><section class="panel"><div class="panel-heading"><h2 class="panel-title">Pagine più consultate</h2></div>${bestPages.length?bestPages.map(([k,n])=>analyticsBar(analyticsLabel(k),n,bestPages[0][1])).join(''):'<p class="form-guide">Nessuna visualizzazione nel periodo selezionato.</p>'}</section><section class="panel"><div class="panel-heading"><h2 class="panel-title">Fasce orarie</h2></div>${bestHours.length?bestHours.map(([hour,n])=>analyticsBar(`${hour}:00–${hour}:59`,n,Math.max(...hourCount.values()))).join(''):'<p class="form-guide">Nessun dato.</p>'}</section></div>`;
    head+=`<div class="analytics-panels mt-20"><section class="panel"><div class="panel-heading"><h2 class="panel-title">Consultazioni per giorno</h2></div>${[...dayCount.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([d,n])=>analyticsBar(d.split('-').reverse().join('/'),n,Math.max(...dayCount.values()))).join('')||'<p class="form-guide">Nessun dato.</p>'}</section><section class="panel"><div class="panel-heading"><h2 class="panel-title">Dispositivi</h2></div>${devices.map(([d,n])=>analyticsBar(d,n,devices[0][1])).join('')||'<p class="form-guide">Nessun dato.</p>'}</section></div>`;
    head+=`<section class="panel mt-20"><div class="panel-heading"><h2 class="panel-title">Conteggi per sezione e ora</h2><span class="panel-caption">Aggregati, non visite individuali</span></div><div class="table-shell"><table class="data-table analytics-table"><thead><tr><th>Giorno</th><th>Ora</th><th>Sezione</th><th>Stagione</th><th>Dispositivo</th><th>Visualizzazioni</th></tr></thead><tbody>${[...rows].sort((a,b)=>b.day.localeCompare(a.day)||b.hour.localeCompare(a.hour)).slice(0,100).map(r=>`<tr><td>${esc(r.day)}</td><td>${esc(r.hour)}:00</td><td>${esc(analyticsLabel(r.page))}</td><td>${esc(r.season)}</td><td>${esc(r.device)}</td><td>${r.count}</td></tr>`).join('')||'<tr><td colspan="6">Nessuna visualizzazione nel periodo.</td></tr>'}</tbody></table></div><p class="notice">Statistiche di utilizzo aggregate. Nessun cookie analytics, ID di sessione, IP, nominativo o email salvati nel foglio. Non sono conteggi di visitatori unici e possono essere incompleti o includere richieste automatiche. Conservazione massima: 90 giorni. <button type="button" class="analytics-privacy-link" data-action="analytics-privacy">Informativa</button>.</p></section>`;
    return head;
  }
  function analyticsExportCSV(){
    if(!canManageFormation()||!state.analyticsRows)return;
    const csv=[['Giorno','Ora','Sezione','Stagione','Dispositivo','Visualizzazioni'],...analyticsFilteredRows().map(r=>[r.day,r.hour,analyticsLabel(r.page),r.season,r.device,r.count])].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
    const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`Expats-Statistiche-Aggregate-${state.analyticsDays}giorni.csv`;document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);
  }

  /* ECONOMIA PRIVATA v1.41. Nessuna informazione economica è caricata in modalità pubblica. */
  const FINANCE_HEADERS={
    Movimenti:['ID','StagioneID','Data','Descrizione','Categoria','Tipo','PrezzoUnitario','Quantita','Scadenza','Note','DocumentoUrl','Attivo'],
    PagamentiMovimenti:['ID','MovimentoID','Data','Importo','Metodo','Note','Attivo'],
    QuoteAtleti:['ID','StagioneID','GiocatoreID','Descrizione','ImportoDovuto','Scadenza','Note','Attivo'],
    PagamentiQuote:['ID','QuotaID','Data','Importo','Metodo','Note','Attivo'],
    Categorie:['ID','Nome','Tipo','Attivo'],
    LogRevisioniContabili:['ID','DataOra','Autore','Scheda','VoceID','Operazione','PrimaJSON','DopoJSON','Motivo']
  };
  const money=v=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(num(v));
  const cents=v=>Math.round((Number(v)||0)*100);
  const fromCents=c=>Math.round(c)/100;
  const asMoney=v=>fromCents(cents(v));
  const finRows=(sheet)=>state.finance?.[sheet]||[];
  const activeFin=(sheet)=>finRows(sheet).filter(r=>r.active);
  const isFinAdmin=()=>canManageFormation();
  const finColumns=(sheet)=>FINANCE_HEADERS[sheet];
  const finValue=(r,k)=>r[k];
  const paymentTotal=(sheet,field,id)=>fromCents(activeFin(sheet).filter(p=>p[field]===id).reduce((a,p)=>a+cents(p.amount),0));
  const movementTotal=m=>fromCents(cents(m.unit)*num(m.qty));
  const remaining=(total,paid)=>fromCents(Math.max(0,cents(total)-cents(paid)));
  const feeCredit=(total,paid)=>remaining(paid,total);
  const finIsoToday=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});
  const finDueLabel=(total,paid,due,fee=false)=>{
    if(fee&&cents(paid)>cents(total))return '<span class="chip success">A credito</span>';
    if(cents(paid)>=cents(total))return '<span class="chip success">Saldato</span>';
    if(due && due<finIsoToday())return '<span class="chip danger">Scaduto</span>';
    if(cents(paid)>0)return '<span class="chip warning">Parziale</span>';
    return '<span class="chip neutral">Da saldare</span>';
  };
  const finFormRow=(label,field)=>`<label class="finance-field"><span>${label}</span>${field}</label>`;
  const finInput=(name,value='',type='text',extra='')=>`<input class="form-control" name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
  const finSelect=(name,options,sel)=>`<select class="form-control" name="${name}">${options.map(([v,t])=>`<option value="${esc(v)}" ${v===sel?'selected':''}>${esc(t)}</option>`).join('')}</select>`;
  const financeCategoryName=id=>finRows('Categorie').find(x=>x.id===id)?.name||id||'Senza categoria';
  const financePlayerName=id=>{const p=state.data.players.find(p=>p.id===id);return p?name(p):'Giocatore non presente';};

  // Quote stagionali solo per tesserati CSI: 15 EUR iscrizione, 13 EUR CSI, 6 EUR per presenza effettiva (campo e arbitro).
  const FIXED_FEE_TITLE='Quota regolamento - tesseramento e presenze';
  const FEE_RATES=Object.freeze({enrollment:15,registration:13,appearance:6});
  // Numero di gare confermato per il campionato 2026/27; non presumere lo stesso calendario per altre stagioni.
  const FINANCE_SEASON_GAMES=Object.freeze({'s-2026-27':18});
  const financeRegistered=(seasonId)=>new Set((state.athleteReady?state.athleteRecords:[]).filter(r=>r.seasonId===seasonId&&r.csi).map(r=>r.playerId));
  const feeBreakdown=(member,csi,appearances)=>({enrollment:csi?FEE_RATES.enrollment:0,registration:csi?FEE_RATES.registration:0,appearances:csi?positiveInt(appearances)*FEE_RATES.appearance:0});
  const feeBreakdownNote=b=>'Quota Iscrizione: '+b.enrollment+' EUR; Tesseramento: '+b.registration+' EUR; Quota Presenze: '+b.appearances+' EUR';
  function readFeeBreakdown(q){
    const m=/^Quota Iscrizione: (\d+) EUR; Tesseramento: (\d+) EUR; Quota Presenze: (\d+) EUR$/.exec(String(q.note||''));
    if(!m)return null;
    const [enrollment,registration,appearances]=m.slice(1).map(Number);
    if(cents(enrollment+registration+appearances)!==cents(q.amount))return null;
    return {enrollment,registration,appearances};
  }
  function fixedFeeChanges(){
    if(!state.athleteReady)throw new Error('Dati Atleti non caricati: impossibile verificare il tesseramento CSI.');
    const played=new Map(statsForSeason(state.seasonId).map(p=>[p.id,positiveInt(p.played)]));
    const registered=financeRegistered(state.seasonId);
    const planned=state.data.players.filter(p=>registered.has(p.id)).map(p=>({id:p.id,breakdown:feeBreakdown(true,true,played.get(p.id)||0)}))
      .map(p=>({...p,amount:p.breakdown.enrollment+p.breakdown.registration+p.breakdown.appearances,note:feeBreakdownNote(p.breakdown)})).filter(p=>p.amount>0);
    const existing=activeFin('QuoteAtleti').filter(q=>q.seasonId===state.seasonId&&q.description===FIXED_FEE_TITLE);
    if(new Set(existing.map(q=>q.playerId)).size!==existing.length)throw new Error('Quote automatiche duplicate: verifica il foglio privato.');
    const entries=[],expected=new Set(planned.map(p=>p.id));
    for(const p of planned){
      const old=existing.find(q=>q.playerId===p.id);
      if(old&&cents(old.amount)===cents(p.amount)&&old.note===p.note)continue;
      entries.push({sheet:'QuoteAtleti',values:[old?.id||uid('quota'),state.seasonId,p.id,FIXED_FEE_TITLE,p.amount,'',p.note,1],previous:old?rawFin('QuoteAtleti',old.id):null,reason:'Tariffe: 15 EUR iscrizione, 13 EUR CSI, 6 EUR presenza (campo e arbitro)'});
    }
    for(const old of existing.filter(q=>!expected.has(q.playerId))){
      const paid=paymentTotal('PagamentiQuote','feeId',old.id);
      if(cents(paid)>0){
        if(cents(old.amount)!==0||!readFeeBreakdown(old))entries.push({sheet:'QuoteAtleti',values:[old.id,old.seasonId,old.playerId,old.description,0,old.due,feeBreakdownNote(feeBreakdown(false,false,0)),1],previous:rawFin('QuoteAtleti',old.id),reason:'Dovuto azzerato; credito atleta conservato'});
        continue;
      }
      entries.push({sheet:'QuoteAtleti',values:[old.id,old.seasonId,old.playerId,old.description,old.amount,old.due,old.note,0],previous:rawFin('QuoteAtleti',old.id),reason:'Non tesserato CSI: nessuna quota automatica dovuta'});
    }
    return {entries};
  }
  async function syncFixedFees(){
    if(!isFinAdmin()||state.busy||!state.financeReady)return;
    state.busy=true;
    try{
      const result=fixedFeeChanges();
      if(!result.entries.length){toast('Le quote sono già aggiornate.');return;}
      if(!window.confirm('Sincronizzare '+result.entries.length+' quote della stagione selezionata? Solo i tesserati CSI devono 15 EUR iscrizione + 13 EUR CSI + 6 EUR per presenza (campo e arbitro). Le quote automatiche dei non tesserati saranno azzerate o annullate; versamenti e debiti extra esistenti saranno conservati.'))return;
      await financeLocked(async lockId=>{
        const next=fixedFeeChanges();
        for(const e of next.entries)validateFinanceWrite(e.sheet,e.values,e.previous,true);
        if(next.entries.length)await financeCommit(next.entries,lockId);
      });
      toast('Quote fisse sincronizzate con successo.');
    }catch(error){toast('Sincronizzazione fallita: '+safeError(error),true);}
    finally{state.busy=false;render();}
  }

  // Saldo consolidato: i versamenti e i debiti extra si compensano solo
  // all'interno dello stesso atleta e della stessa stagione, senza spostare le righe contabili.
  function financePlayerBalances(seasonId){
    const groups=new Map();
    for(const q of activeFin('QuoteAtleti').filter(x=>x.seasonId===seasonId)){
      let g=groups.get(q.playerId);
      if(!g){g={playerId:q.playerId,fixed:0,enrollment:0,registration:0,appearances:0,legacyFixed:0,needsSync:false,extra:0,paidCents:0,rows:[],target:null};groups.set(q.playerId,g);}
      g.rows.push(q);
      if(q.description===FIXED_FEE_TITLE){
        g.fixed+=cents(q.amount);g.target=q;
        const b=readFeeBreakdown(q);
        if(b){g.enrollment+=cents(b.enrollment);g.registration+=cents(b.registration);g.appearances+=cents(b.appearances);}
        else{g.needsSync=true;g.legacyFixed+=cents(q.amount);}
      }
      else g.extra+=cents(q.amount);
      g.paidCents+=cents(paymentTotal('PagamentiQuote','feeId',q.id));
    }
    return [...groups.values()].map(g=>({...g,target:g.target||g.rows[0],fixed:fromCents(g.fixed),enrollment:fromCents(g.enrollment),registration:fromCents(g.registration),appearances:fromCents(g.appearances),legacyFixed:fromCents(g.legacyFixed),extra:fromCents(g.extra),total:fromCents(g.fixed+g.extra),paid:fromCents(g.paidCents),pending:fromCents(Math.max(0,g.fixed+g.extra-g.paidCents)),credit:fromCents(Math.max(0,g.paidCents-g.fixed-g.extra))}));
  }

  const financeSeasonPlayer=id=>seasonPlayer(state.data.players.find(p=>p.id===id),state.seasonId);
  const financeJersey=id=>{const p=financeSeasonPlayer(id);return p?playerJerseys(p,false,state.seasonId):'—';};
  const financeJerseySort=id=>{const p=financeSeasonPlayer(id);return p&&p.number!==null&&p.number!==undefined&&p.number!==''&&Number.isFinite(Number(p.number))?Number(p.number):null;};
  const financeBalanceColumns=[['number','Maglia'],['name','Atleta'],['enrollment','Quota Iscrizione','15 €'],['registration','Tesseramento','13 €'],['appearances','Quota Presenze','6 € / presenza'],['extra','Debiti Extra'],['total','Totale dovuto'],['paid','Versato'],['pending','Da saldare'],['credit','Credito'],['status','Stato']];
  const financeDetailColumns=[['number','Maglia'],['name','Atleta'],['description','Quota'],['amount','Dovuto'],['paid','Versato'],['pending','Residuo'],['credit','Credito'],['due','Scadenza'],['status','Stato']];
  const financeBalanceStatus=g=>g.pending>0?'In debito':g.credit>0?'A credito':'In pari';
  function financeSortHeader(columns,scope){
    const sort=scope==='detail'?state.financeDetailSort:state.financeSort;
    return columns.map(([key,label,sub])=>'<th class="sortable finance-sort-head" aria-sort="'+(sort.key===key?(sort.dir===1?'ascending':'descending'):'none')+'"><button type="button" class="finance-sort-button" data-action="finance-sort" data-scope="'+scope+'" data-key="'+key+'" title="Ordina per '+esc(label)+'">'+esc(label)+' <span class="finance-sort-arrow" aria-hidden="true">'+(sort.key===key?(sort.dir===1?'↑':'↓'):'↕')+'</span>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</button></th>').join('')+'<th>Azioni</th>';
  }
  function financeSortRows(rows,sort,getValue){
    return [...rows].sort((a,b)=>{
      const av=getValue(a,sort.key),bv=getValue(b,sort.key);
      const missing=v=>v===null||v===undefined||v==='';
      if(missing(av)!==missing(bv))return missing(av)?1:-1;
      const cmp=missing(av)?0:typeof av==='number'&&typeof bv==='number'?av-bv:String(av).localeCompare(String(bv),'it',{numeric:true,sensitivity:'base'});
      return cmp*sort.dir||financePlayerName(a.playerId).localeCompare(financePlayerName(b.playerId),'it',{sensitivity:'base'})||String(a.playerId).localeCompare(String(b.playerId))||String(a.id||'').localeCompare(String(b.id||''));
    });
  }
  function financeBalanceSortValue(g,key){
    if(key==='number')return financeJerseySort(g.playerId);
    if(key==='name')return financePlayerName(g.playerId);
    if(key==='status')return financeBalanceStatus(g);
    if(g.needsSync&&['enrollment','registration','appearances'].includes(key))return null;
    return g[key];
  }
  function financeDetailSortValue(r,key){
    const paid=paymentTotal('PagamentiQuote','feeId',r.id);
    if(key==='number')return financeJerseySort(r.playerId);
    if(key==='name')return financePlayerName(r.playerId);
    if(key==='paid')return paid;
    if(key==='amount')return asMoney(r.amount);
    if(key==='pending')return remaining(r.amount,paid);
    if(key==='credit')return feeCredit(r.amount,paid);
    if(key==='status')return cents(paid)>cents(r.amount)?'A credito':cents(paid)===cents(r.amount)?'Saldato':r.due&&r.due<finIsoToday()?'Scaduto':paid>0?'Parziale':'Da saldare';
    return r[key];
  }
  // Mostra le presenze effettive della stagione accanto all'importo salvato.
  // Non attribuire a un importo non sincronizzato un numero di gare errato.
  function financeAppearanceCell(amount,played){
    const count=positiveInt(played);
    const stale=cents(amount)!==count*cents(FEE_RATES.appearance);
    return '<td>'+money(amount)+' <small class="finance-appearance-count'+(stale?' finance-sync-needed':'')+'"'+(stale?' title="Importo salvato diverso dalla quota calcolata sulle presenze attuali. Verifica prima di sincronizzare."':'')+'>('+count+' '+(count===1?'presenza':'presenze')+(stale?' attuali':'')+')</small></td>';
  }
  function renderPlayerBalances(){
    if(!state.athleteReady)return '<p class="import-error">Tesseramenti CSI non disponibili: aggiorna i Dati Atleti prima di visualizzare le quote.</p>';
    const registered=financeRegistered(state.seasonId);
    const groups=financeSortRows(financePlayerBalances(state.seasonId).filter(g=>registered.has(g.playerId)),state.financeSort,financeBalanceSortValue);
    const played=new Map(statsForSeason(state.seasonId).map(p=>[p.id,positiveInt(p.played)]));
    const rows=groups.map(g=>{
      const status=g.pending>0?'debt':g.credit>0?'credit':'settled';
      const chip=g.pending>0?'<span class="chip danger">In debito</span>':g.credit>0?'<span class="chip success">A credito</span>':'<span class="chip neutral">In pari</span>';
      const parts=g.needsSync?'<td colspan="3" class="finance-sync-needed">'+money(g.fixed)+' · Da sincronizzare</td>':'<td>'+money(g.enrollment)+'</td><td>'+money(g.registration)+'</td>'+financeAppearanceCell(g.appearances,played.get(g.playerId)||0);
      return '<tr class="finance-balance-'+status+'"><td class="finance-jersey">'+financeJersey(g.playerId)+'</td><td><strong>'+esc(financePlayerName(g.playerId))+'</strong></td>'+parts+'<td>'+money(g.extra)+'</td><td>'+money(g.total)+'</td><td>'+money(g.paid)+'</td><td class="'+(g.pending>0?'finance-debt-value':'finance-zero-value')+'">'+money(g.pending)+'</td><td class="'+(g.credit>0?'finance-credit-value':'finance-zero-value')+'">'+money(g.credit)+'</td><td>'+chip+'</td><td><button class="btn btn-secondary btn-small" data-action="finance-pay-fee" data-id="'+esc(g.target.id)+'">Versamento</button></td></tr>';
    }).join('');
    return (groups.some(g=>g.needsSync)?'<p class="notice finance-sync-needed">Sono presenti quote con la tariffa precedente. Premi Sincronizza quote per ricalcolarle e visualizzare le tre componenti; fino ad allora valgono gli importi salvati.</p>':'')+'<div class="table-shell"><table class="data-table finance-table finance-balances"><thead><tr>'+financeSortHeader(financeBalanceColumns,'balance')+'</tr></thead><tbody>'+(rows||'<tr><td colspan="12">Nessuna quota per questa stagione. Sincronizza le quote o aggiungi un debito.</td></tr>')+'</tbody></table></div>';
  }
  // Ripartizione del saldo consolidato: prima gli arretrati, poi la quota
  // della stagione, infine gli anticipi. Non cambia i movimenti di cassa.
  function financeAllocateReceipts(g){
    const arrears=Math.max(0,cents(g.extra)),current=Math.max(0,cents(g.fixed)),paid=Math.max(0,cents(g.paid));
    const arrearsPaid=Math.min(arrears,paid);
    const currentPaid=Math.min(current,paid-arrearsPaid);
    return {arrearsDue:fromCents(arrears),arrearsPaid:fromCents(arrearsPaid),arrearsPending:fromCents(arrears-arrearsPaid),currentDue:fromCents(current),currentPaid:fromCents(currentPaid),currentPending:fromCents(current-currentPaid),advance:fromCents(paid-arrearsPaid-currentPaid)};
  }
  // Stima dinamica delle entrate future: dati sportivi reali, solo tesserati CSI.
  // La proiezione non scrive nel registro contabile e non include arretrati.
  function financeForecast(seasonId,summary){
    if(!state.athleteReady)return {available:false,reason:'Dati Atleti non disponibili: impossibile stimare le quote.'};
    const registered=financeRegistered(seasonId);
    const players=statsForSeason(seasonId).filter(p=>registered.has(p.id));
    const appearances=players.reduce((sum,p)=>sum+positiveInt(p.played),0);
    const fixed=players.length*(FEE_RATES.enrollment+FEE_RATES.registration);
    const expectedDues=fromCents(cents(fixed)+appearances*cents(FEE_RATES.appearance));
    const accrued=fromCents(cents(expectedDues)+cents(summary.incomeTotal));
    const planned=FINANCE_SEASON_GAMES[seasonId];
    const today=finIsoToday();
    const observedIds=new Set(state.data.lineups.filter(l=>one(l.played)).map(l=>l.matchId));
    const games=state.data.matches.filter(m=>m.seasonId===seasonId&&!m.noStats&&m.date&&m.date<=today&&observedIds.has(m.id));
    const gameIds=new Set(games.map(m=>m.id));
    const observed=state.data.lineups.filter(l=>gameIds.has(l.matchId)&&registered.has(l.playerId)&&one(l.played)).length;
    const played=gameIds.size;
    const average=played?observed/played:null;
    const syncNeeded=cents(expectedDues)!==cents(summary.currentDues);
    const base={accrued,expectedDues,registered:players.length,appearances,observed,played,planned,average,syncNeeded};
    if(!Number.isInteger(planned)||planned<=0)return {...base,available:false,reason:'Numero di gare totali non configurato per questa stagione.'};
    const remainingGames=Math.max(0,planned-played);
    if(remainingGames>0&&average===null)return {...base,remainingGames,available:false,reason:'Non ci sono ancora partite con presenze registrate: media non disponibile.'};
    const futureAppearances=remainingGames*(average||0);
    const future=fromCents(Math.round(futureAppearances*cents(FEE_RATES.appearance)));
    const projected=fromCents(cents(accrued)+cents(future));
    const result=fromCents(cents(projected)-cents(summary.expenseTotal));
    return {...base,available:true,remainingGames,futureAppearances,future,projected,result};
  }
  function financeSummary(){
    const moves=activeFin('Movimenti').filter(x=>x.seasonId===state.seasonId);
    const dues=activeFin('QuoteAtleti').filter(x=>x.seasonId===state.seasonId);
    const income=moves.filter(m=>m.type==='ENTRATA');const expense=moves.filter(m=>m.type==='USCITA');
    const summed=items=>fromCents(items.reduce((a,m)=>a+cents(movementTotal(m)),0));
    const paid=items=>fromCents(items.reduce((a,m)=>a+cents(paymentTotal('PagamentiMovimenti','movementId',m.id)),0));
    const duesPaid=fromCents(dues.reduce((a,d)=>a+cents(paymentTotal('PagamentiQuote','feeId',d.id)),0));
    const duesTarget=fromCents(dues.reduce((a,d)=>a+cents(d.amount),0));
    const totals={expenseTotal:summed(expense),expensePaid:paid(expense),incomeTotal:summed(income),incomePaid:paid(income),duesTotal:duesTarget,duesPaid};
    totals.pendingExpense=remaining(totals.expenseTotal,totals.expensePaid);
    totals.pendingIncome=remaining(totals.incomeTotal,totals.incomePaid);
    // Non compensare i debiti di un atleta con gli anticipi di un altro.
    const balances=financePlayerBalances(state.seasonId);
    const allocation=balances.map(financeAllocateReceipts);
    const sumAllocated=key=>fromCents(allocation.reduce((a,g)=>a+cents(g[key]),0));
    totals.currentDues=sumAllocated('currentDue');
    totals.currentDuesPaid=sumAllocated('currentPaid');
    totals.currentDuesPending=sumAllocated('currentPending');
    totals.arrearsDue=sumAllocated('arrearsDue');
    totals.arrearsPaid=sumAllocated('arrearsPaid');
    totals.arrearsPending=sumAllocated('arrearsPending');
    totals.pendingDues=fromCents(cents(totals.currentDuesPending)+cents(totals.arrearsPending));
    totals.duesCredit=sumAllocated('advance');
    totals.seasonIncomeTotal=fromCents(cents(totals.incomeTotal)+cents(totals.currentDues));
    totals.seasonIncomePaid=fromCents(cents(totals.incomePaid)+cents(totals.currentDuesPaid));
    totals.seasonResult=fromCents(cents(totals.seasonIncomeTotal)-cents(totals.expenseTotal));
    totals.cashIncome=fromCents(cents(totals.incomePaid)+cents(totals.duesPaid));
    totals.balance=fromCents(cents(totals.cashIncome)-cents(totals.expensePaid));
    return totals;
  }
  const csvEscape=v=>'"'+String(v??'').replaceAll('"','""')+'"';
  function financeExport(){
    if(!isFinAdmin()||!state.financeReady)return;
    const rows=[['TIPO','DATA','DESCRIZIONE','CATEGORIA','IMPORTO','PAGATO','RESIDUO VOCE','SCADENZA','CREDITO VOCE','RESIDUO ATLETA (una volta per atleta)','CREDITO ATLETA (una volta per atleta)','QUOTA ISCRIZIONE','TESSERAMENTO','QUOTA PRESENZE','QUOTA PRECEDENTE DA SINCRONIZZARE','ARRETRATI TOTALI ATLETA','ARRETRATI RECUPERATI ATLETA','ARRETRATI DA RECUPERARE ATLETA','QUOTE STAGIONALI DOVUTE ATLETA','QUOTE STAGIONALI INCASSATE ATLETA','QUOTE STAGIONALI DA INCASSARE ATLETA','ANTICIPO ATLETA']];
    for(const m of activeFin('Movimenti').filter(x=>x.seasonId===state.seasonId)){
      const total=movementTotal(m),paid=paymentTotal('PagamentiMovimenti','movementId',m.id);
      rows.push([m.type,m.date,m.description,financeCategoryName(m.category),total,paid,remaining(total,paid),m.due,0,'','','','','','',...Array(7).fill('')]);
    }
    for(const g of financePlayerBalances(state.seasonId)){
      const allocation=financeAllocateReceipts(g);
      for(const [i,q] of g.rows.entries()){
        const paid=paymentTotal('PagamentiQuote','feeId',q.id);
        const fixed=q.description===FIXED_FEE_TITLE,b=fixed?readFeeBreakdown(q):null;
        rows.push([fixed?'QUOTA STAGIONALE':'ARRETRATO','',financePlayerName(q.playerId)+' · '+q.description,fixed?'Quote stagionali':'Debiti stagioni precedenti',q.amount,paid,remaining(q.amount,paid),q.due,feeCredit(q.amount,paid),i===0?g.pending:'',i===0?g.credit:'',b?.enrollment??'',b?.registration??'',b?.appearances??'',fixed&&!b?q.amount:'',...(i===0?[allocation.arrearsDue,allocation.arrearsPaid,allocation.arrearsPending,allocation.currentDue,allocation.currentPaid,allocation.currentPending,allocation.advance]:Array(7).fill(''))]);
      }
    }
    const blob=new Blob(['\ufeff'+rows.map(r=>r.map(csvEscape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),link=el('a',{href:url,download:`Expats-contabilita-${activeSeason().name.replace('/','-')}.csv`});
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function renderFeeDetails(rows){return `<div class="table-shell"><table class="data-table finance-table"><thead><tr>${financeSortHeader(financeDetailColumns,'detail')}</tr></thead><tbody>${financeSortRows(rows,state.financeDetailSort,financeDetailSortValue).map(r=>{const paid=paymentTotal('PagamentiQuote','feeId',r.id),rem=remaining(r.amount,paid);return `<tr><td class="finance-jersey">${financeJersey(r.playerId)}</td><td><strong>${esc(financePlayerName(r.playerId))}</strong></td><td>${esc(r.description)}${r.note?`<small>${esc(r.note)}</small>`:''}</td><td>${money(r.amount)}</td><td>${money(paid)}</td><td>${money(rem)}</td><td>${feeCredit(r.amount,paid)>0?`<strong>${money(feeCredit(r.amount,paid))}</strong>`:money(0)}</td><td>${r.due?esc(localeDate(r.due)):'—'}</td><td>${finDueLabel(r.amount,paid,r.due,true)}</td><td><div class="finance-actions">${r.description===FIXED_FEE_TITLE?'':`<button class="btn btn-secondary btn-small" data-action="finance-fee" data-id="${esc(r.id)}">Modifica</button>`}<button class="btn btn-secondary btn-small" data-action="finance-pay-fee" data-id="${esc(r.id)}">Versamento</button><button class="btn btn-secondary btn-small" data-action="finance-history" data-kind="fee" data-id="${esc(r.id)}">Storico</button>${r.description===FIXED_FEE_TITLE?'':`<button class="btn btn-danger btn-small" data-action="finance-remove" data-kind="QuoteAtleti" data-id="${esc(r.id)}">Annulla</button>`}</div></td></tr>`}).join('')||'<tr><td colspan="10">Non sono state assegnate quote individuali a questa stagione.</td></tr>'}</tbody></table></div>`;}
  function renderFinance(){
    if(!isFinAdmin())return '';
    const head=intro('AREA RISERVATA','Spese società','Contabilità della società e quote individuali degli atleti, separate per stagione.',`<button class="btn btn-secondary" data-action="finance-refresh">↻ Aggiorna</button><button class="btn btn-secondary" data-action="finance-export">↓ CSV</button>`);
    if(!CFG.financeSpreadsheetId)return head+`<section class="panel"><h2 class="panel-title">Attiva l'archivio privato</h2><p class="form-guide">Esegui <strong>aggiornaDatabaseV140()</strong> in Apps Script e inserisci <code>financeSpreadsheetId</code> nel tuo config.js. Non usare il foglio pubblico della rosa.</p></section>`;
    if(state.financeLoading)return head+`<section class="panel"><p class="form-guide">Caricamento dati economici riservati…</p></section>`;
    if(state.financeError)return head+`<section class="panel"><p class="import-error">${esc(state.financeError)}</p><p class="form-guide">Controlla le intestazioni e i permessi del foglio Google privato.</p><button class="btn btn-secondary" data-action="finance-refresh">Riprova</button></section>`;
    if(!state.financeReady)return head+`<section class="panel"><p class="form-guide">Apri <strong>Spese società</strong> oppure premi Aggiorna per caricare l'archivio privato.</p></section>`;
    const s=financeSummary();
    const renderKpis=cards=>`<section class="finance-kpis">${cards.map(([label,value])=>`<div class="finance-kpi"><small>${esc(label)}</small><strong class="${value<0?'finance-negative':''}">${money(value)}</strong></div>`).join('')}</section>`;
    const forecast=financeForecast(state.seasonId,s);
    const forecastCards=[['ENTRATE MATURATE / REGISTRATE AD OGGI',forecast.accrued??s.seasonIncomeTotal]];
    if(forecast.available)forecastCards.push(['ENTRATE FUTURE STIMATE',forecast.future],['ENTRATE PREVISTE A FINE STAGIONE',forecast.projected],['SPESE COMPLESSIVE REGISTRATE',s.expenseTotal],['RISULTATO PREVISTO A FINE STAGIONE',forecast.result]);
    else forecastCards.push(['SPESE COMPLESSIVE REGISTRATE',s.expenseTotal]);
    let body=`<h2 class="panel-title">Proiezione economica · ${esc(activeSeason().name)}</h2><p class="notice">${forecast.available?'Gare con presenze: '+forecast.played+' / '+forecast.planned+' · Gare rimanenti: '+forecast.remainingGames+' · Media tesserati in campo: '+(forecast.average===null?'—':forecast.average.toLocaleString('it-IT',{minimumFractionDigits:2,maximumFractionDigits:2}))+' · Presenze future stimate: '+forecast.futureAppearances.toLocaleString('it-IT',{maximumFractionDigits:1})+'.':'Proiezione non disponibile: '+esc(forecast.reason)} La stima mantiene il numero di tesserati, la media attuale e le spese registrate. Comprende le altre entrate societarie già inserite, esclude arretrati e anticipi non maturati. Non stima spese non ancora inserite.</p>`+(forecast.syncNeeded?'<p class="notice finance-sync-needed">Le quote maturate secondo le statistiche e la tariffa attuale differiscono dal registro salvato. Premi Sincronizza quote per aggiornare gli importi individuali e i saldi contabili.</p>':'')+renderKpis(forecastCards)+`<h2 class="panel-title mt-20">Contabilità registrata · ${esc(activeSeason().name)}</h2><p class="notice">Valori effettivamente registrati nel foglio contabile, distinti dalla proiezione futura.</p>`+renderKpis([['ENTRATE STAGIONALI REGISTRATE',s.seasonIncomeTotal],['ENTRATE STAGIONALI INCASSATE',s.seasonIncomePaid],['QUOTE STAGIONALI DA INCASSARE',s.currentDuesPending],['SPESE DA SALDARE',s.pendingExpense]])+`<h2 class="panel-title mt-20">Arretrati delle stagioni precedenti</h2><p class="notice">Debiti Extra: recupero di quote pregresse, non entrate di competenza della stagione corrente. Per ogni atleta i versamenti coprono prima gli arretrati, poi le quote stagionali e infine generano credito.</p>`+renderKpis([['ARRETRATI TOTALI',s.arrearsDue],['ARRETRATI RECUPERATI',s.arrearsPaid],['ARRETRATI DA RECUPERARE',s.arrearsPending]])+`<h2 class="panel-title mt-20">Cassa effettiva</h2><p class="notice">Comprende tutte le somme incassate nella contabilità della stagione selezionata, inclusi gli arretrati recuperati e gli anticipi dei giocatori. Non è un saldo bancario cumulato tra stagioni.</p>`+renderKpis([['INCASSI COMPLESSIVI',s.cashIncome],['USCITE PAGATE',s.expensePaid],['SALDO DI CASSA',s.balance],['CREDITO GIOCATORI',s.duesCredit]]);
    body+=`<div class="finance-toolbar"><button class="btn ${state.financeTab==='movimenti'?'btn-primary':'btn-secondary'}" data-action="finance-tab" data-tab="movimenti">Movimenti società</button><button class="btn ${state.financeTab==='quote'?'btn-primary':'btn-secondary'}" data-action="finance-tab" data-tab="quote">Quote giocatori</button><button class="btn ${state.financeTab==='categorie'?'btn-primary':'btn-secondary'}" data-action="finance-tab" data-tab="categorie">Categorie</button><button class="btn ${state.financeTab==='storico'?'btn-primary':'btn-secondary'}" data-action="finance-tab" data-tab="storico">Storico e annullati</button></div>`;
    if(state.financeTab==='movimenti'){
      const rows=activeFin('Movimenti').filter(r=>r.seasonId===state.seasonId).sort((a,b)=>b.date.localeCompare(a.date));
      body+=`<section class="panel"><div class="panel-heading"><h2 class="panel-title">Entrate e uscite · ${esc(activeSeason().name)}</h2><button class="btn btn-primary" data-action="finance-movement">＋ Nuovo movimento</button></div><div class="table-shell"><table class="data-table finance-table"><thead><tr><th>Data</th><th>Descrizione</th><th>Tipo / categoria</th><th>Importo</th><th>Pagato</th><th>Residuo</th><th>Stato</th><th>Azioni</th></tr></thead><tbody>${rows.map(r=>{const total=movementTotal(r),paid=paymentTotal('PagamentiMovimenti','movementId',r.id),rem=remaining(total,paid);return `<tr><td>${esc(localeDate(r.date))}</td><td><strong>${esc(r.description)}</strong>${r.due?`<small>Scadenza: ${esc(localeDate(r.due))}</small>`:''}${r.documentUrl&&/^https:\/\//.test(r.documentUrl)?`<small><a href="${esc(r.documentUrl)}" target="_blank" rel="noopener noreferrer">Documento ↗</a></small>`:''}</td><td>${r.type==='ENTRATA'?'Entrata':'Uscita'}<small>${esc(financeCategoryName(r.category))}</small></td><td>${money(total)}</td><td>${money(paid)}</td><td>${money(rem)}</td><td>${finDueLabel(total,paid,r.due)}</td><td><div class="finance-actions"><button class="btn btn-secondary btn-small" data-action="finance-movement" data-id="${esc(r.id)}">Modifica</button><button class="btn btn-secondary btn-small" data-action="finance-pay-movement" data-id="${esc(r.id)}" ${rem<=0?'disabled':''}>Pagamento</button><button class="btn btn-secondary btn-small" data-action="finance-history" data-kind="movement" data-id="${esc(r.id)}">Storico</button><button class="btn btn-danger btn-small" data-action="finance-remove" data-kind="Movimenti" data-id="${esc(r.id)}">Annulla</button></div></td></tr>`}).join('')||'<tr><td colspan="8">Nessun movimento per questa stagione.</td></tr>'}</tbody></table></div><p class="notice">Gli importi versati sono registrati separatamente. Per una sponsorizzazione crea un'Entrata, non una spesa negativa.</p></section>`;
    }else if(state.financeTab==='quote'){
      const registered=financeRegistered(state.seasonId);
      const rows=activeFin('QuoteAtleti').filter(r=>r.seasonId===state.seasonId&&registered.has(r.playerId)).sort((a,b)=>financePlayerName(a.playerId).localeCompare(financePlayerName(b.playerId),'it'));
      body+=`<section class="panel"><div class="panel-heading"><h2 class="panel-title">Quote individuali · ${esc(activeSeason().name)}</h2><div class="finance-actions"><button class="btn btn-secondary" data-action="finance-sync-fixed">↻ Sincronizza quote</button><button class="btn btn-primary" data-action="finance-fee">＋ Aggiungi debito extra</button></div></div><p class="notice"><strong>Regola fissa:</strong> Solo per i tesserati CSI: 15 € di iscrizione, 13 € di tesseramento e 6 € per ogni presenza stagionale effettiva (affitto campo e pagamento arbitro inclusi). I non tesserati non maturano quote automatiche e non compaiono nella lista. Le sole convocazioni non producono addebiti. I Debiti Extra sono arretrati di stagioni precedenti: concorrono al saldo individuale, ma sono contabilizzati a parte e non costituiscono entrate della stagione corrente. Il credito di un atleta compensa tutte le sue quote della stagione, comprese quelle future dopo la sincronizzazione. Non trasferire due volte gli arretrati. Eventuali posizioni contabili dei non tesserati sono conservate in Storico e annullati, senza alterare gli incassi. Sincronizza per aggiornare gli importi.</p>${renderPlayerBalances()}<details class="mt-20"><summary><strong>Dettaglio singole voci e storico versamenti</strong></summary><p class="notice">I residui e i crediti qui sotto sono riferiti alle singole voci, prima della compensazione individuale. Per il saldo effettivo usa la tabella sopra.</p>${renderFeeDetails(rows)}</details><p class="notice">Le quote previste non sono incassi. Entrano nel saldo soltanto i versamenti realmente registrati.</p></section>`;
    }else if(state.financeTab==='storico'){
      if(state.athleteReady){
        const registered=financeRegistered(state.seasonId);
        const excluded=activeFin('QuoteAtleti').filter(r=>r.seasonId===state.seasonId&&!registered.has(r.playerId));
        if(excluded.length)body+=`<section class="panel mt-20"><h2 class="panel-title">Posizioni contabili conservate · non tesserati</h2><p class="notice">Non compaiono nelle quote giocatori. I versamenti e i debiti extra già registrati restano disponibili e concorrono alla contabilità. Sincronizza le quote per azzerare eventuali importi automatici precedenti.</p>${renderFeeDetails(excluded)}</section>`;
      }else body+='<p class="notice">Tesseramenti non disponibili: impossibile distinguere le posizioni dei non tesserati.</p>';
      const inactive=[...finRows('Movimenti').filter(r=>!r.active&&r.seasonId===state.seasonId).map(r=>({id:r.id,label:r.description,amount:movementTotal(r),kind:'movement'})),...finRows('QuoteAtleti').filter(r=>!r.active&&r.seasonId===state.seasonId).map(r=>({id:r.id,label:financePlayerName(r.playerId)+' · '+r.description,amount:r.amount,kind:'fee'}))];
      const logs=finRows('LogRevisioniContabili').slice().reverse();
      const dataLabel=r=>{try{const v=JSON.parse(r);return Array.isArray(v)?v.map(x=>String(x??'')).join(' · '):'—';}catch(_){return '—';}};
      body+=`<section class="panel"><h2 class="panel-title">Voci annullate · ${esc(activeSeason().name)}</h2><p class="notice">Non partecipano ai totali. Le voci precedenti alla v1.41 non hanno una data di annullamento registrata.</p><div class="table-shell"><table class="data-table"><thead><tr><th>Voce</th><th>Importo</th><th>Stato</th><th>Storico</th></tr></thead><tbody>${inactive.map(r=>`<tr><td>${esc(r.label)}</td><td>${money(r.amount)}</td><td><span class="chip danger">Annullata</span>${cancelInfo(r.kind==='fee'?'QuoteAtleti':'Movimenti',r.id)}</td><td><button class="btn btn-secondary btn-small" data-action="finance-history" data-kind="${r.kind}" data-id="${esc(r.id)}">Versamenti</button></td></tr>`).join('')||'<tr><td colspan="4">Nessuna voce annullata.</td></tr>'}</tbody></table></div></section><section class="panel mt-20"><h2 class="panel-title">Registro revisioni · tutte le stagioni</h2><p class="notice">Da v1.41, operazioni dall’app. Le modifiche dirette al foglio non vengono registrate qui.</p><div class="table-shell"><table class="data-table"><thead><tr><th>Data e ora</th><th>Scheda</th><th>Operazione</th><th>Dettagli</th></tr></thead><tbody>${logs.map(r=>`<tr><td>${esc(String(r.date).replace('T',' ').slice(0,19))} UTC</td><td>${esc(r.sheet)}</td><td>${esc(r.op)}</td><td><details><summary>Prima / dopo</summary><p>Autore: ${esc(r.author)}</p>${r.reason?`<p>Motivo: ${esc(r.reason)}</p>`:''}<p>Voce: ${esc(r.target)}</p><p>Prima: ${esc(dataLabel(r.before))}</p><p>Dopo: ${esc(dataLabel(r.after))}</p></details></td></tr>`).join('')||'<tr><td colspan="4">Nessuna revisione dopo la migrazione.</td></tr>'}</tbody></table></div></section>`;
    }else{
      const cats=activeFin('Categorie');
      body+=`<section class="panel"><div class="panel-heading"><h2 class="panel-title">Categorie personalizzate</h2><button class="btn btn-primary" data-action="finance-category">＋ Nuova categoria</button></div><div class="finance-category-grid">${cats.map(x=>`<div class="finance-category"><strong>${esc(x.name)}</strong><span>${x.type==='ENTRATA'?'Entrate':'Uscite'}</span><button class="btn btn-secondary btn-small" data-action="finance-category" data-id="${esc(x.id)}">Modifica</button></div>`).join('')||'<p class="form-guide">Nessuna categoria disponibile.</p>'}</div></section>`;
    }
    return head+banner()+body;
  }
  async function loadFinancePrivate(){
    if(!isFinAdmin()||!CFG.financeSpreadsheetId||CFG.financeSpreadsheetId===CFG.spreadsheetId)return;
    if(state.financeLoading)return;
    state.financeLoading=true;state.financeError='';const token=state.token;render();
    try{
      const query=new URLSearchParams();Object.keys(FINANCE_HEADERS).forEach(x=>query.append('ranges',`'${x}'!A:P`));
      query.set('valueRenderOption','UNFORMATTED_VALUE');
      const result=await googleAPI('/values:batchGet?'+query.toString(),{spreadsheetId:CFG.financeSpreadsheetId});
      if(token!==state.token||!isFinAdmin())return;
      const parsed={};
      for(const [index,sheet] of Object.keys(FINANCE_HEADERS).entries()){
        const cells=result.valueRanges?.[index]?.values||[],headers=FINANCE_HEADERS[sheet];
        if(headers.some((h,i)=>String(cells[0]?.[i]||'')!==h))throw new Error('La scheda '+sheet+' non è pronta. Esegui aggiornaDatabaseV141().');
        parsed[sheet]=cells.slice(1).map((r,i)=>{
          const row={_row:i+2};headers.forEach((h,j)=>row[h]=r[j]??'');return row;
        }).filter(r=>String(r.ID).trim());
      }
      const toObj=(r,keys)=>Object.fromEntries(keys.map(([k,h])=>[k,r[h]]));
      state.financeRaw=parsed;
      state.finance={
        Movimenti:parsed.Movimenti.map(r=>({...toObj(r,[['id','ID'],['seasonId','StagioneID'],['date','Data'],['description','Descrizione'],['category','Categoria'],['type','Tipo'],['unit','PrezzoUnitario'],['qty','Quantita'],['due','Scadenza'],['note','Note'],['documentUrl','DocumentoUrl']]),active:one(r.Attivo),_row:r._row})),
        PagamentiMovimenti:parsed.PagamentiMovimenti.map(r=>({...toObj(r,[['id','ID'],['movementId','MovimentoID'],['date','Data'],['amount','Importo'],['method','Metodo'],['note','Note']]),active:one(r.Attivo),_row:r._row})),
        QuoteAtleti:parsed.QuoteAtleti.map(r=>({...toObj(r,[['id','ID'],['seasonId','StagioneID'],['playerId','GiocatoreID'],['description','Descrizione'],['amount','ImportoDovuto'],['due','Scadenza'],['note','Note']]),active:one(r.Attivo),_row:r._row})),
        PagamentiQuote:parsed.PagamentiQuote.map(r=>({...toObj(r,[['id','ID'],['feeId','QuotaID'],['date','Data'],['amount','Importo'],['method','Metodo'],['note','Note']]),active:one(r.Attivo),_row:r._row})),
        Categorie:parsed.Categorie.map(r=>({...toObj(r,[['id','ID'],['name','Nome'],['type','Tipo']]),active:one(r.Attivo),_row:r._row})),
        LogRevisioniContabili:parsed.LogRevisioniContabili.map(r=>({...toObj(r,[['id','ID'],['date','DataOra'],['author','Autore'],['sheet','Scheda'],['target','VoceID'],['op','Operazione'],['before','PrimaJSON'],['after','DopoJSON'],['reason','Motivo']]),_row:r._row}))
      };
      for(const sheet of ['Movimenti','PagamentiMovimenti','QuoteAtleti','PagamentiQuote'])for(const r of state.finance[sheet]){if('date' in r)r.date=padDate(r.date);if('due' in r)r.due=padDate(r.due);}
      state.financeReady=true;
    }catch(error){state.financeReady=false;state.financeError=safeError(error);}
    finally{state.financeLoading=false;render();}
  }
  // Lock cooperativo condiviso sul documento: Google Sheets rifiuta titoli/ID duplicati.
  // ID diverso per ogni acquisizione; commit e rimozione del proprio lock sono atomici.
  const FINANCE_LOCK_TITLE='__EXPATS_FINANCE_LOCK_V141';
  async function financeLocked(task){
    if(!isFinAdmin())throw new Error('Accesso riservato all’amministratore.');
    if(await verifyGoogleIdentity()!==adminEmail())throw new Error('Account amministratore non verificato.');
    const id=1+(crypto.getRandomValues(new Uint32Array(1))[0]%2000000000);
    const marker=uid('lock');
    const metadata=()=>googleAPI('?fields=sheets(properties(sheetId,title))',{spreadsheetId:CFG.financeSpreadsheetId});
    let acquired=false;
    try{
      try{
        await googleAPI(':batchUpdate',{spreadsheetId:CFG.financeSpreadsheetId,method:'POST',body:JSON.stringify({requests:[
          {addSheet:{properties:{sheetId:id,title:FINANCE_LOCK_TITLE,hidden:true,gridProperties:{rowCount:1,columnCount:3}}}},
          {updateCells:{start:{sheetId:id,rowIndex:0,columnIndex:0},rows:[rowCells([marker,new Date().toISOString(),state.accountEmail])],fields:'userEnteredValue'}}
        ]})});
        acquired=true;
      }catch(error){
        // Anche dopo una risposta di rete ambigua, non utilizzare il lock di un altro client.
        const meta=await metadata().catch(()=>null);
        const lock=meta?.sheets?.find(x=>x.properties.title===FINANCE_LOCK_TITLE);
        if(lock?.properties.sheetId===id){
          const v=await googleAPI(`/values/${encodeURIComponent("'"+FINANCE_LOCK_TITLE+"'!A1:C1")}?valueRenderOption=UNFORMATTED_VALUE`,{spreadsheetId:CFG.financeSpreadsheetId}).catch(()=>null);
          acquired=v?.values?.[0]?.[0]===marker;
        }
        if(!acquired)throw new Error(lock?'Contabilità occupata da un altro salvataggio. Riprova. Se il blocco persiste, vedi LEGGIMI.':safeError(error));
      }
      if(state.financeLoading)throw new Error('Archivio in aggiornamento. Riprova.');
      await loadFinancePrivate();if(!state.financeReady||!isFinAdmin())throw new Error('Impossibile rileggere l’archivio privato.');
      return await task(id);
    }finally{
      if(acquired&&isFinAdmin()){
        // Il commit riuscito elimina già il foglio; se ancora presente si elimina solo l'ID acquisito.
        try{const meta=await metadata();if(meta.sheets?.some(x=>x.properties.sheetId===id&&x.properties.title===FINANCE_LOCK_TITLE))await googleAPI(':batchUpdate',{spreadsheetId:CFG.financeSpreadsheetId,method:'POST',body:JSON.stringify({requests:[{deleteSheet:{sheetId:id}}]})});}
        catch(err){console.warn('Lock contabile da verificare:',safeError(err));}
      }
    }
  }
  const rawFin=(sheet,id)=>state.financeRaw?.[sheet]?.find(r=>String(r.ID)===String(id));
  const finSnapshot=(sheet,r)=>r?FINANCE_HEADERS[sheet].map(h=>r[h]??''):null;
  async function financeCommit(entries,lockId){
    if(!isFinAdmin())throw new Error('Sessione scaduta.');
    const meta=await googleAPI('?fields=sheets(properties(sheetId,title))',{spreadsheetId:CFG.financeSpreadsheetId});
    const ids=Object.fromEntries((meta.sheets||[]).map(x=>[x.properties.title,x.properties.sheetId]));
    if(ids.LogRevisioniContabili===undefined)throw new Error('Registro revisioni mancante.');
    if(!lockId||ids[FINANCE_LOCK_TITLE]!==lockId)throw new Error('Blocco contabile perso: riapri la voce.');
    const audit=[],requests=[];
    for(const {sheet,values,previous,reason=''} of entries){
      if(ids[sheet]===undefined)throw new Error('Scheda mancante: '+sheet);
      const rows=[rowCells(values)];
      requests.push(previous?{updateCells:{start:{sheetId:ids[sheet],rowIndex:previous._row-1,columnIndex:0},rows,fields:'userEnteredValue'}}:{appendCells:{sheetId:ids[sheet],rows,fields:'userEnteredValue'}});
      const activeIndex=FINANCE_HEADERS[sheet].indexOf('Attivo');
      const op=!previous?'CREAZIONE':activeIndex>=0&&!one(values[activeIndex])?'ANNULLAMENTO':'MODIFICA';
      audit.push(rowCells([uid('rev'),new Date().toISOString(),state.accountEmail,sheet,values[0],op,JSON.stringify(finSnapshot(sheet,previous)),JSON.stringify(values),String(reason).slice(0,300)]));
    }
    if(!requests.length)return;
    requests.push({appendCells:{sheetId:ids.LogRevisioniContabili,rows:audit,fields:'userEnteredValue'}});
    requests.push({deleteSheet:{sheetId:lockId}});
    try{await googleAPI(':batchUpdate',{spreadsheetId:CFG.financeSpreadsheetId,method:'POST',body:JSON.stringify({requests})});}catch(err){throw new Error('Salvataggio non confermato. Aggiorna e verifica il registro prima di riprovare: '+safeError(err));}
    await loadFinancePrivate();
  }
  function validateFinanceWrite(sheet,values,previous,automatic=false){
    const [id,link]=values;
    if(sheet==='QuoteAtleti'&&!automatic&&(String(values[3])===FIXED_FEE_TITLE||String(previous?.Descrizione)===FIXED_FEE_TITLE))throw new Error('Quota automatica non modificabile manualmente.');
    if(sheet==='QuoteAtleti'&&!previous&&!automatic&&(!state.athleteReady||!financeRegistered(values[1]).has(values[2])))throw new Error('Le nuove quote sono riservate ai tesserati CSI.');
    const isPayment=sheet==='PagamentiQuote'||sheet==='PagamentiMovimenti';
    if(isPayment&&one(values[6])){
      const fee=sheet==='PagamentiQuote';
      const target=activeFin(fee?'QuoteAtleti':'Movimenti').find(x=>x.id===link);
      if(!target)throw new Error('Voce non più disponibile.');
      const paid=activeFin(sheet).filter(p=>(fee?p.feeId:p.movementId)===link&&p.id!==id).reduce((a,p)=>a+cents(p.amount),0);
      if(cents(values[3])<=0||(!fee&&paid+cents(values[3])>cents(movementTotal(target))))throw new Error('Importo non valido o superiore al residuo del movimento.');
    }
    if(sheet==='Movimenti'||sheet==='QuoteAtleti'){
      const fee=sheet==='QuoteAtleti';
      const paid=paymentTotal(fee?'PagamentiQuote':'PagamentiMovimenti',fee?'feeId':'movementId',id);
      const total=fee?asMoney(values[4]):fromCents(Math.round(cents(values[6])*num(values[7])));
      if((!fee&&cents(paid)>cents(total))||(!one(values[fee?7:11])&&cents(paid)>0))throw new Error('Esistono versamenti: aggiorna il residuo prima di modificare.');
      if(fee&&one(values[7])&&(!Number.isFinite(Number(values[4]))||Number(values[4])<0))throw new Error('Importo quota non valido.');
      if(fee&&one(values[7])){
        if(previous&&String(previous.GiocatoreID)!==String(values[2]))throw new Error('Il destinatario di una quota esistente non è modificabile.');
        if(activeFin('QuoteAtleti').some(q=>q.id!==id&&q.seasonId===values[1]&&q.playerId===values[2]&&String(q.description).trim().toLowerCase()===String(values[3]).trim().toLowerCase()))throw new Error('Esiste già una quota con questa descrizione per l’atleta.');
      }
    }
  }
  async function writeFin(sheet,values,row=0,reason=''){
    if(!isFinAdmin()||!state.financeReady)throw new Error('Archivio privato non pronto.');
    const prev=row?rawFin(sheet,values[0]):null;
    const before=JSON.stringify(finSnapshot(sheet,prev));
    if(row&&!prev)throw new Error('Voce non trovata.');
    await financeLocked(async(lockId)=>{
      const fresh=rawFin(sheet,values[0]);
      if(JSON.stringify(finSnapshot(sheet,fresh))!==before)throw new Error('Dati modificati da un’altra scheda: riapri la voce.');
      validateFinanceWrite(sheet,values,fresh);
      await financeCommit([{sheet,values,previous:fresh,reason}],lockId);
    });
  }
  function finCheckedForm(){const f=document.getElementById('finance-form');if(!f)throw new Error('Modulo non trovato');return Object.fromEntries(new FormData(f).entries());}
  function finPositive(v,label){const n=Number(String(v).replace(',','.'));if(!Number.isFinite(n)||n<=0)throw new Error(label+' deve essere maggiore di zero.');return asMoney(n);}
  function financeMovementForm(id=''){
    const m=finRows('Movimenti').find(x=>x.id===id),categories=activeFin('Categorie').filter(c=>c.type===(m?.type||'USCITA'));
    const fields=[finFormRow('Descrizione *',finInput('description',m?.description||'','text','required maxlength="120"')),finFormRow('Tipo',finSelect('type',[['USCITA','Uscita'],['ENTRATA','Entrata']],m?.type||'USCITA')),finFormRow('Categoria',finSelect('category',[['','Senza categoria'],...activeFin('Categorie').map(c=>[c.id,c.name+' · '+(c.type==='ENTRATA'?'Entrata':'Uscita')])],m?.category||'')),finFormRow('Data',finInput('date',m?.date||finIsoToday(),'date','required')),finFormRow('Prezzo unitario (€)',finInput('unit',m?.unit??'','number','min="0.01" step="0.01" required')),finFormRow('Quantità',finInput('qty',m?.qty??1,'number','min="1" step="0.01" required')),finFormRow('Scadenza',finInput('due',m?.due||'','date')),finFormRow('Documento (URL HTTPS)',finInput('documentUrl',m?.documentUrl||'','url')),finFormRow('Note',`<textarea class="form-control" name="note" rows="2" maxlength="500">${esc(m?.note||'')}</textarea>`)];
    modal(m?'Modifica movimento':'Nuovo movimento',`<form id="finance-form" class="finance-form" onsubmit="return false">${fields.join('')}</form><p class="form-guide">I pagamenti parziali si registrano dopo aver creato il movimento.</p>`,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="finance-save-movement" data-id="${esc(id)}">Salva movimento</button>`,true);
  }
  function financeFeeForm(id=''){
    const q=finRows('QuoteAtleti').find(x=>x.id===id);
    if(!state.athleteReady&&!q){toast('Tesseramenti non disponibili.',true);return;}
    const registered=financeRegistered(state.seasonId);
    const options=state.data.players.filter(p=>registered.has(p.id)).sort((a,b)=>name(a).localeCompare(name(b),'it')).map(p=>[p.id,name(p)]);
    if(q&&!options.some(x=>x[0]===q.playerId))options.push([q.playerId,financePlayerName(q.playerId)]);
    if(!options.length){toast('Nessun tesserato CSI nella stagione selezionata.',true);return;}
    const fields=[finFormRow('Giocatore',q?`<input type="hidden" name="playerId" value="${esc(q.playerId)}"><input class="form-control" value="${esc(financePlayerName(q.playerId))}" readonly><small>Il destinatario non si cambia: annulla e crea una nuova quota se necessario.</small>`:finSelect('playerId',options,options[0][0])),finFormRow('Causale debito',finInput('description',q?.description||'','text','required maxlength="100" placeholder="Es. Debito stagione 2025/26"')),finFormRow('Importo dovuto (€)',finInput('amount',q?.amount??'','number','min="0.01" step="0.01" required')),finFormRow('Scadenza',finInput('due',q?.due||'','date')),finFormRow('Note',`<textarea class="form-control" name="note" rows="2" maxlength="500">${esc(q?.note||'')}</textarea>`)];
    modal(q?'Modifica debito extra':'Aggiungi debito extra',`<form id="finance-form" class="finance-form" onsubmit="return false">${fields.join('')}</form><p class="form-guide">Inserisci esclusivamente arretrati di stagioni precedenti. Il debito concorre al saldo individuale, ma non alle entrate della stagione corrente. Non trasferisce automaticamente quote da altre stagioni: evita duplicazioni.</p>`,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="finance-save-fee" data-id="${esc(id)}">Salva debito</button>`);
  }
  function financeCategoryForm(id=''){
    const c=finRows('Categorie').find(x=>x.id===id);
    modal(c?'Modifica categoria':'Nuova categoria',`<form id="finance-form" class="finance-form" onsubmit="return false">${finFormRow('Nome',finInput('name',c?.name||'','text','required maxlength="80"'))}${finFormRow('Tipo',finSelect('type',[['USCITA','Uscite'],['ENTRATA','Entrate']],c?.type||'USCITA'))}</form>`,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="finance-save-category" data-id="${esc(id)}">Salva categoria</button>`);
  }
  function financeBulkFeeForm(){
    const players=playersInSeason(state.seasonId);
    modal('Assegna quota a tutta la rosa',`<p class="form-guide">La quota sarà creata soltanto per i ${players.length} giocatori iscritti alla stagione selezionata che non hanno già una quota con la stessa descrizione. Le quote individuali esistenti restano invariate.</p><form id="finance-form" class="finance-form" onsubmit="return false">${finFormRow('Nome quota',finInput('description','Quota stagionale','text','required maxlength="100"'))}${finFormRow('Importo per atleta (€)',finInput('amount','','number','min="0.01" step="0.01" required'))}${finFormRow('Scadenza',finInput('due','','date'))}</form>`,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="finance-save-fee-bulk">Assegna quote</button>`);
  }
  async function financeSaveBulkFees(){
    if(!isFinAdmin()||state.busy)return;
    try{
      const f=finCheckedForm(),description=String(f.description||'').trim(),amount=finPositive(f.amount,'Importo quota');
      if(!description)throw new Error('Indica il nome della quota.');
      const existing=new Set(activeFin('QuoteAtleti').filter(q=>q.seasonId===state.seasonId&&q.description.toLowerCase()===description.toLowerCase()).map(q=>q.playerId));
      const due=f.due||'';const values=playersInSeason(state.seasonId).filter(p=>!existing.has(p.id)).map(p=>[uid('quota'),state.seasonId,p.id,description,amount,due,'',1]);
      if(!values.length)throw new Error('Tutti i giocatori hanno già questa quota.');
      if(!window.confirm(`Assegnare ${values.length} quote da ${money(amount)} ciascuna?`))return;
      state.busy=true;
      await financeLocked(async(lockId)=>{
        for(const v of values)validateFinanceWrite('QuoteAtleti',v,null);
        await financeCommit(values.map(v=>({sheet:'QuoteAtleti',values:v,previous:null})),lockId);
      });
      closeModal();toast(`Assegnate ${values.length} quote individuali.`);
    }catch(err){toast('Quote non assegnate: '+safeError(err),true);}finally{state.busy=false;}
  }
  function financePaymentForm(kind,id){
    const fee=kind==='fee',rec=finRows(fee?'QuoteAtleti':'Movimenti').find(x=>x.id===id&&x.active);
    if(!rec)return;
    const group=fee?financePlayerBalances(rec.seasonId).find(g=>g.playerId===rec.playerId):null;
    const total=group?group.total:movementTotal(rec),paid=group?group.paid:paymentTotal('PagamentiMovimenti','movementId',id),rem=remaining(total,paid);
    if(!fee&&rem<=0){toast('Il saldo è già completo.',true);return;}
    const fields=[finFormRow('Data versamento',finInput('date',finIsoToday(),'date','required')),finFormRow('Importo (€)',finInput('amount',rem>0?rem:'','number','min="0.01" step="0.01" required')),finFormRow('Metodo',finSelect('method',[['Bonifico','Bonifico'],['Contanti','Contanti'],['Online','Pagamento online'],['Carta','Carta'],['Altro','Altro']],'Bonifico')),finFormRow('Note',finInput('note','','text','maxlength="250"'))];
    modal(fee?'Registra versamento atleta':'Registra pagamento / incasso',`<p class="form-guide"><strong>${esc(fee?financePlayerName(rec.playerId)+' · saldo complessivo':rec.description)}</strong> · Residuo ${money(rem)}${fee?' · Credito '+money(feeCredit(total,paid))+'<br>Il versamento copre prima gli arretrati delle stagioni precedenti, poi le quote della stagione corrente; eventuali eccedenze diventano credito.':''}</p><form id="finance-form" class="finance-form" onsubmit="return false">${fields.join('')}</form>`,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="finance-save-payment" data-kind="${fee?'fee':'movement'}" data-id="${esc(id)}">Registra versamento</button>`);
  }
  async function financeSave(kind,id=''){
    if(state.busy)return;
    try{
      const f=finCheckedForm(),now=finIsoToday();let sheet,values,old;
      if(kind==='movement'){
        sheet='Movimenti';old=finRows(sheet).find(r=>r.id===id);
        const title=String(f.description||'').trim();if(!title)throw new Error('Indica la descrizione.');
        const unit=finPositive(f.unit,'Prezzo unitario'),qty=Number(f.qty);
        if(!Number.isFinite(qty)||qty<1)throw new Error('La quantità deve essere almeno 1.');
        const type=f.type==='ENTRATA'?'ENTRATA':'USCITA',cat=activeFin('Categorie').find(c=>c.id===f.category);
        if(cat && cat.type!==type)throw new Error('La categoria non corrisponde al tipo di movimento.');
        const url=String(f.documentUrl||'').trim();if(url&&!/^https:\/\//i.test(url))throw new Error('Il documento deve utilizzare un collegamento HTTPS.');
        const total=fromCents(Math.round(cents(unit)*qty));
        if(total<paymentTotal('PagamentiMovimenti','movementId',id))throw new Error('L’importo non può essere inferiore ai pagamenti già registrati.');
        values=[old?.id||uid('mov'),old?.seasonId||state.seasonId, f.date||now,title,f.category||'',type,unit,qty,f.due||'',String(f.note||'').slice(0,500),url,1];
      }else if(kind==='fee'){
        sheet='QuoteAtleti';old=finRows(sheet).find(r=>r.id===id);
        if(old?.description===FIXED_FEE_TITLE)throw new Error('Usa Sincronizza quote per modificare la quota automatica.');
        if(!state.data.players.some(p=>p.id===f.playerId))throw new Error('Giocatore non valido.');
        const amount=finPositive(f.amount,'Importo debito'),description=String(f.description||'').trim();
        if(!description)throw new Error('Indica la causale del debito.');
        if(description.toLowerCase()===FIXED_FEE_TITLE.toLowerCase())throw new Error('La causale della quota automatica è riservata.');
        values=[old?.id||uid('quota'),old?.seasonId||state.seasonId,old?.playerId||f.playerId,description.slice(0,100),amount,f.due||'',String(f.note||'').slice(0,500),1];
      }else if(kind==='category'){
        sheet='Categorie';old=finRows(sheet).find(r=>r.id===id);
        const label=String(f.name||'').trim();if(!label)throw new Error('Indica un nome categoria.');
        values=[old?.id||uid('cat'),label,f.type==='ENTRATA'?'ENTRATA':'USCITA',1];
      }else throw new Error('Operazione sconosciuta.');
      state.busy=true;await writeFin(sheet,values,old?old._row:0);closeModal();toast('Dati economici salvati nel foglio privato.');
    }catch(err){toast('Operazione non riuscita: '+safeError(err),true);}finally{state.busy=false;}
  }
  async function financeSavePayment(kind,id){
    if(state.busy)return;
    try{
      const f=finCheckedForm(),isFee=kind==='fee';
      const target=activeFin(isFee?'QuoteAtleti':'Movimenti').find(x=>x.id===id);
      if(!target)throw new Error('Voce non più disponibile.');
      const remain=remaining(isFee?target.amount:movementTotal(target),paymentTotal(isFee?'PagamentiQuote':'PagamentiMovimenti',isFee?'feeId':'movementId',id));
      const amount=finPositive(f.amount,'Versamento');
      if(!isFee&&cents(amount)>cents(remain))throw new Error('Versamento superiore al residuo disponibile.');
      const sheet=isFee?'PagamentiQuote':'PagamentiMovimenti';
      state.busy=true;await writeFin(sheet,[uid('pag'),id,f.date||finIsoToday(),amount,String(f.method||'Altro'),String(f.note||'').slice(0,250),1]);closeModal();toast('Versamento registrato.');
    }catch(err){toast('Pagamento non registrato: '+safeError(err),true);}finally{state.busy=false;}
  }
  const cancellationLog=(sheet,id)=>finRows('LogRevisioniContabili').slice().reverse().find(x=>x.sheet===sheet&&x.target===id&&x.op==='ANNULLAMENTO');
  const cancelInfo=(sheet,id)=>{const r=cancellationLog(sheet,id);return r?`<small>${esc(new Date(r.date).toLocaleString('it-IT',{timeZone:'Europe/Rome'}))}${r.reason?' · '+esc(r.reason):''}</small>`:'<small>Data non registrata</small>';};
  function financePaymentHistory(kind,id){
    const fee=kind==='fee',target=finRows(fee?'QuoteAtleti':'Movimenti').find(x=>x.id===id);
    if(!target)return;
    const sheet=fee?'PagamentiQuote':'PagamentiMovimenti',rows=finRows(sheet).filter(p=>(fee?p.feeId:p.movementId)===id);
    const total=fee?target.amount:movementTotal(target),paid=paymentTotal(sheet,fee?'feeId':'movementId',id);
    const heading=fee?financePlayerName(target.playerId)+' · '+target.description:target.description;
    const html=`<p class="form-guide"><strong>${esc(heading)}</strong><br>Totale ${money(total)} · Registrato ${money(paid)} · Residuo ${money(remaining(total,paid))}${fee?' · Credito '+money(feeCredit(total,paid)):''}.</p><div class="table-shell"><table class="data-table finance-table"><thead><tr><th>Data</th><th>Metodo</th><th>Importo</th><th>Note</th><th>Azioni</th></tr></thead><tbody>${rows.map(p=>`<tr><td>${esc(localeDate(p.date))}</td><td>${esc(p.method)}</td><td>${money(p.amount)}</td><td>${esc(p.note||'—')}</td><td>${p.active?`<button class="btn btn-danger btn-small" data-action="finance-cancel-payment" data-kind="${kind}" data-id="${esc(p.id)}">Annulla versamento</button>`:`<span class="chip danger">Annullato</span>${cancelInfo(sheet,p.id)}`}</td></tr>`).join('')||'<tr><td colspan="5">Nessun versamento registrato.</td></tr>'}</tbody></table></div>`;
    modal('Storico versamenti',html,`<button class="btn btn-secondary" data-action="close-modal">Chiudi</button>`,true);
  }
  async function financeCancelPayment(kind,id){
    if(!isFinAdmin()||state.busy)return;
    const sheet=kind==='fee'?'PagamentiQuote':'PagamentiMovimenti';
    const payment=finRows(sheet).find(p=>p.id===id&&p.active);if(!payment)return;
    if(!window.confirm('Annullare questo versamento? Rimarrà nel foglio privato come riga disattivata.'))return;
    const reason=window.prompt('Motivo dell’annullamento (facoltativo):','');if(reason===null)return;
    const link=kind==='fee'?payment.feeId:payment.movementId;
    state.busy=true;try{
      await writeFin(sheet,[payment.id,link,payment.date,payment.amount,payment.method,payment.note,0],payment._row,reason);
      closeModal();toast('Versamento annullato; saldi ricalcolati.');
    }catch(err){toast('Non è stato possibile annullare il pagamento: '+safeError(err),true);}finally{state.busy=false;}
  }
  async function financeRemove(kind,id){
    if(!isFinAdmin()||state.busy||!['Movimenti','QuoteAtleti'].includes(kind))return;
    const item=finRows(kind).find(x=>x.id===id&&x.active);if(!item)return;
    if(kind==='QuoteAtleti'&&item.description===FIXED_FEE_TITLE){toast('Quota automatica: modifica presenze o tesseramento e sincronizza.',true);return;}
    const isFee=kind==='QuoteAtleti',paid=paymentTotal(isFee?'PagamentiQuote':'PagamentiMovimenti',isFee?'feeId':'movementId',id);
    if(cents(paid)>0){toast('Voce con versamenti registrati: non può essere annullata. Correggi prima i pagamenti nel foglio privato.',true);return;}
    if(!window.confirm('Annullare questa voce? Lo storico rimarrà nel foglio privato.'))return;
    const reason=window.prompt('Motivo dell’annullamento (facoltativo):','');if(reason===null)return;
    state.busy=true;try{
      const values=isFee?[item.id,item.seasonId,item.playerId,item.description,item.amount,item.due,item.note,0]:[item.id,item.seasonId,item.date,item.description,item.category,item.type,item.unit,item.qty,item.due,item.note,item.documentUrl,0];
      await writeFin(kind,values,item._row,reason);toast('Voce annullata.');
    }catch(err){toast('Annullamento non riuscito: '+safeError(err),true);}finally{state.busy=false;}
  }

  function renderSettings() {
    return intro('CONNESSIONE E DATI','Configurazione','Gestione del collegamento con il foglio Google e stato del progetto.')+banner()+
    `<div class="two-cards"><div class="panel"><div class="panel-heading"><h2 class="panel-title">🔐 Stato connessione</h2></div><div class="breakdown"><div><span>Versione applicazione</span><strong>${VERSION}</strong></div><div><span>Origine dati</span><strong>${state.source==='drive'?'Google Drive':'Demo locale'}</strong></div><div><span>Modalità</span><strong>${editor()?'Google OAuth attivo':'Sola consultazione'}</strong></div><div><span>Archivio</span><strong>${CFG.spreadsheetId?'Configurato':'Da configurare'}</strong></div></div><p class="notice">Le autorizzazioni di scrittura non sono affidate al sito GitHub: le controlla Google tramite i permessi del foglio.</p></div>
      <div class="panel"><div class="panel-heading"><h2 class="panel-title">📂 Dove sono salvati i dati?</h2></div><p class="form-guide">Statistiche e stati pubblici si trovano nel foglio condiviso. Dati Atleti, formazioni, contabilità e Analytics utilizzano documenti privati distinti.</p><div class="breakdown">${SHEETS.map(s=>`<div><span>${esc(s)}</span><strong>Google Sheets</strong></div>`).join('')}</div>${CFG.spreadsheetId?`<p><a target="_blank" rel="noopener noreferrer" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.spreadsheetId)}/edit">Apri archivio Google Sheets ↗</a></p>`:''}</div></div>
    <div class="panel mt-20"><div class="panel-heading"><h2 class="panel-title">🎨 Ruoli, stati e colori</h2></div><p class="form-guide">Personalizza ruoli e stati, compreso il colore di ciascuno. Il tipo Portiere resta un attributo dei ruoli. Le scelte sono memorizzate su Google Sheets e sono valide per tutti.</p><div class="intro-buttons"><button class="btn btn-secondary only-editor" data-action="manage-roles">Gestisci ruoli e colori</button><button class="btn btn-secondary only-editor" data-action="manage-states">Gestisci stati e colori</button></div><div class="catalog-overview">${availableRoles().map(x=>roleBadge(x.name)).join(' ')}${availableStates().map(x=>statusBadge(x.id)).join(' ')}</div></div>
    <div class="panel mt-20"><div class="panel-heading"><h2 class="panel-title">🚀 Messa online</h2></div><div class="two-cards"><div class="info-step"><h3>1. Aggiorna il database esistente</h3><p>Solo se parti da una versione precedente alla v1.11 esegui <strong>aggiornaDatabaseV111</strong> in Apps Script: aggiunge le colonne per il ruolo partita e per distinguere gol fatti/subiti, preservando i dati. Da versioni precedenti alla v1.9 occorre prima aggiornare lo schema AutogolFavore.</p></div><div class="info-step"><h3>2. Proteggi l'accesso amministrativo</h3><p>Mantieni gli ID già funzionanti in <strong>config.js</strong> e aggiungi la proprietà <strong>adminEmail</strong> con la tua email Google. La cancellazione delle partite sarà disponibile soltanto dopo l'identificazione dell'account amministratore. Non condividere i permessi Editor del Google Sheet con altri utenti.</p></div><div class="info-step"><h3>3. Consolida la v1.41</h3><p>Esegui <strong>aggiornaDatabaseV141</strong>, imposta formationsSpreadsheetId, aggiorna il deployment Analytics e poi i file GitHub. Vedi LEGGIMI.md.</p></div><div class="info-step"><h3>4. Campionato storico 2025/26</h3><p>Seleziona 2025/26 → Campionato e collega i widget ufficiali del Girone B. I vecchi widget del Girone A sono esclusi. Per importare classifica e calendario in-app usa i pulsanti di importazione. Solo se vuoi registrare i risultati anche nelle partite interne della squadra, usa l’importazione CSV; i dati individuali storici non vengono modificati dai widget.</p></div></div><p class="notice mt-20">Per tutte le istruzioni operative, vedere il file LEGGIMI.md incluso nel progetto.</p></div>`;
  }
  function render() {
    if(!state.data.seasons.some(s=>s.id===state.seasonId)) state.seasonId=defaultSeason()?.id||'';
    if((state.view==='formation'||state.view==='athletes'||state.view==='analytics'||state.view==='finance')&&!canManageFormation())state.view='league';
    if(state.view==='settings'&&!editor())state.view='league';
    renderNav();
    if(CFG.spreadsheetId&&state.source==='demo'){$('#main-content').innerHTML=`<section class="panel"><h2>${state.lastError?'Dati non disponibili':'Caricamento dati…'}</h2><p>${state.lastError?'Impossibile caricare il database. Premi Aggiorna per riprovare.':'Sincronizzazione del database Expats F.C.'}</p></section>`;return;}
    const content=({dashboard:renderDashboard,players:renderPlayers,matches:renderMatches,rankings:renderRankings,league:renderLeague,seasons:renderSeasons,formation:renderFormation,athletes:renderAthletes,analytics:renderAnalytics,finance:renderFinance,settings:renderSettings}[state.view]||renderDashboard)();
    $('#main-content').innerHTML=content;
  }
  function navigate(view) { if((view==='formation'||view==='athletes'||view==='analytics'||view==='finance')&&!canManageFormation())return;if(view==='settings'&&!editor())return;const changed=state.view!==view;state.view=view;render();if(view==='analytics' && changed)loadAnalytics();if(view==='finance' && (!state.financeReady||state.financeError))loadFinancePrivate();if(changed)analyticsTrackPage();window.scrollTo({top:0,behavior:'smooth'}); }
  function closeModal() { $('#modal-root').replaceChildren();document.body.style.overflow=''; }
  function modal(title,body,footer='',wide=false) {
    $('#modal-root').innerHTML=`<div class="modal-backdrop" data-backdrop="true"><div class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-header"><h2 id="modal-title">${esc(title)}</h2><button class="modal-close" data-action="close-modal" aria-label="Chiudi finestra">×</button></div><div class="modal-body">${body}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}</div></div>`;
    document.body.style.overflow='hidden';
    $('.modal .form-control')?.focus();
  }
  function profile(playerId) {
    const p=statsForSeason(state.seasonId).find(p=>p.id===playerId); if(!p)return;
    const played=state.data.lineups.filter(l=>l.playerId===p.id && state.data.matches.some(m=>m.id===l.matchId&&m.seasonId===state.seasonId));
    const body=`<div class="profile-hero"><div class="player-portrait">${playerJerseys(p,true,state.seasonId)}</div><div><div class="eyebrow">SCHEDA GIOCATORE</div><h3 class="profile-title">${esc(name(p))}</h3>${statusBadge(effectiveStatus(p))} <span class="profile-role-badges">${roleBadge(p.role)}</span></div></div><div class="profile-stats">${[['Convocazioni',p.called],['Presenze',p.played],['Gol',rosterGoalText(p)],['Assist',p.assists],['Gialli',p.yellow],['Rossi',p.red],...(isAfterFirstSeason(state.seasonId)?[['Stagioni',seasonsPlayed(p.id)]]:[])].map(([label,n])=>`<div><strong>${n}</strong><small>${label}</small></div>`).join('')}</div>${p.notes?`<p class="form-guide">${esc(p.notes)}</p>`:''}<hr class="soft-rule"><h3 class="panel-title">Statistiche registrate per partita</h3>${played.length?played.map(l=>{const m=state.data.matches.find(m=>m.id===l.matchId);return `<div class="result-line"><span>${esc(m?.opponent)} · ${localeDate(m?.date)}</span><span>${matchKeeper(l,state.seasonId)?'🧤 Portiere':'⚽ Movimento'} · Gol ${goalText(l)} · 🎯 ${positiveInt(l.assists)}${m?.noStats?' · Non conteggiata':''}</span></div>`}).join(''):'<p class="form-guide">Le statistiche pregresse sono aggregate; non è disponibile il dettaglio delle vecchie partite.</p>'}`;
    modal(name(p),body,`<button class="btn btn-secondary" data-action="close-modal">Chiudi</button><button class="btn btn-secondary only-editor" data-action="edit-baseline" data-id="${esc(p.id)}">Correggi pregresso</button><button class="btn btn-primary only-editor" data-action="edit-player" data-id="${esc(p.id)}">Modifica giocatore</button>${isMember(p.id,state.seasonId)?`<button class="btn btn-danger only-editor" data-action="remove-from-roster" data-id="${esc(p.id)}">Rimuovi dalla rosa ${esc(activeSeason().name)}</button>`:`<button class="btn btn-secondary only-editor" data-action="restore-to-roster" data-id="${esc(p.id)}">Reinserisci in rosa ${esc(activeSeason().name)}</button>`}`);
  }
  function playerForm(playerId='') {
    if(!editor()) {toast('Accedi con Google per modificare i dati.',true);return;}
    const p=state.data.players.find(p=>p.id===playerId);
    const options=(values,current,labels={})=>values.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(labels[v]||v)}</option>`).join('');
    const shirtNumbers=Array.from({length:100},(_,i)=>i);
    const seasonal=state.data.seasons.map(season=>{
      const r=p?registration(p.id,season.id):null;
      const existing=p&&isMember(p.id,season.id);
      const values=r?seasonPlayer(p,season.id):existing?seasonPlayer(p,season.id):{number:0,keeperNumber:null,role:'',status:'ATTIVO'};
      const selectedRoles=rolesOf(values.role);
      const isDual=dualKitNeeded(values.role,p?.id,season.id);
      const roles=[...availableRoles(),...selectedRoles.filter(name=>!availableRoles().some(r=>r.name===name)).map(name=>({name,color:roleColor(name)}))];
      const statuses=availableStates().concat(values.status&&!availableStates().some(item=>item.id===values.status)?[{id:values.status,name:statusText(values.status)}]:[]);
      return `<div class="season-registration" data-season-id="${esc(season.id)}" data-player-id="${esc(p?.id||'')}"><label class="membership-option"><input type="checkbox" data-season-field="inRoster" ${p?(existing?'checked':''):(season.id===state.seasonId?'checked':'')}> <strong>${esc(season.name)}</strong> · In rosa</label>
        <div class="season-registration-fields"><div class="field"><label>${isKeeperRole(values.role)&&!hasOutfieldRole(values.role)?'Maglia arancione (portiere)':'Maglia azzurra / maglia principale'}</label><select class="form-control" data-season-field="number">${shirtNumbers.map(n=>`<option value="${n}" ${n===num(values.number)?'selected':''}>${n===0?'0 · senza numero':n}</option>`).join('')}</select></div>
        <div class="field"><label>Ruoli (selezione multipla)</label><div class="role-checkbox-list" role="group" aria-label="Ruoli ${esc(season.name)}">${roles.map(r=>`<label class="role-check-option"><input type="checkbox" data-season-field="role" value="${esc(r.name)}" ${selectedRoles.includes(r.name)?'checked':''}>${roleBadge(r.name)}</label>`).join('')}</div></div>
        <div class="field"><label>Stato</label><select class="form-control" data-season-field="status">${statuses.map(x=>`<option value="${esc(x.id)}" ${x.id===(values.status||'ATTIVO')?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="field dual-keeper-kit" ${isDual?'':'hidden'}><label>Maglia arancione (portiere)</label><select class="form-control" data-season-field="keeperNumber"><option value="" ${values.keeperNumber==null?'selected':''}>Stesso numero della maglia azzurra</option>${shirtNumbers.filter(n=>n>0).map(n=>`<option value="${n}" ${n===values.keeperNumber?'selected':''}>${n}</option>`).join('')}</select><small>Numero indipendente, valido solo per questa stagione.</small></div></div></div>`;
    }).join('');
    const form=`<form id="player-form"><div class="field-grid"><div class="field"><label for="p-firstName">Nome *</label><input class="form-control" name="firstName" id="p-firstName" value="${esc(p?.firstName||'')}" required maxlength="70"></div>
      <div class="field"><label for="p-lastName">Cognome *</label><input class="form-control" name="lastName" id="p-lastName" value="${esc(p?.lastName||'')}" required maxlength="70"></div>
      <div class="field full"><label>Maglia, ruoli e stato per stagione</label><small>Puoi assegnare più ruoli selezionando le caselle. Quando il giocatore fa anche il portiere, puoi assegnare due numeri di maglia diversi. Ogni stagione ha valori indipendenti. Modificare il 2026/27 non cambia il 2025/26. Puoi togliere la spunta a una stagione senza cancellarne lo storico.</small><div class="season-registration-list">${seasonal}</div></div>
      <div class="field full"><label for="p-notes">Note generali</label><textarea class="form-control" id="p-notes" name="notes" rows="3">${esc(p?.notes||'')}</textarea></div></div></form>`;
    modal(p?'Modifica giocatore':'Aggiungi giocatore',form,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="save-player" data-id="${esc(p?.id||'')}">Salva su Drive</button>`,true);
  }
  function seasonForm(seasonId='') {
    if(!editor()){toast('Accedi con Google per gestire le stagioni.',true);return;}
    const current=state.data.seasons.find(s=>s.id===seasonId);
    const body=`<form id="season-form"><div class="field-grid"><div class="field full"><label>Nome stagione *</label><input class="form-control" name="name" required placeholder="Es. 2026/27" maxlength="70" value="${esc(current?.name||'')}"></div><div class="field"><label>Data inizio</label><input class="form-control" type="date" name="start" value="${esc(current?.start||'')}"></div><div class="field"><label>Data fine</label><input class="form-control" type="date" name="end" value="${esc(current?.end||'')}"></div></div></form>`;
    modal(current?'Modifica stagione':'Nuova stagione',body,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="save-season" data-id="${esc(current?.id||'')}">${current?'Salva modifiche':'Crea stagione'}</button>`);
  }
  function lineupEditor(match,seasonId) {
    const allIds=new Set(state.data.players.filter(p=>isMember(p.id,seasonId)).map(p=>p.id));
    state.data.lineups.filter(l=>l.matchId===match?.id).forEach(l=>allIds.add(l.playerId));
    const players=[...state.data.players].filter(p=>allIds.has(p.id)).map(p=>seasonPlayer(p,seasonId)).sort((a,b)=>num(a.number)-num(b.number)||name(a).localeCompare(name(b),'it'));
    const stored=new Map(state.data.lineups.filter(l=>l.matchId===match?.id).map(l=>[l.playerId,l]));
    return `<div class="lineup-controls"><button type="button" class="btn btn-secondary btn-small" data-action="mark-all-called">✓ Convoca tutti</button><button type="button" class="btn btn-secondary btn-small" data-action="clear-all-called">× Azzera convocazioni</button><span id="lineup-summary" class="lineup-summary" aria-live="polite"></span></div><p class="form-guide">Il ruolo della partita è indipendente da quello stagionale: puoi indicare “Portiere” anche per un giocatore normalmente di movimento. Le reti subite si attribuiscono ai portieri effettivamente presenti.</p><div class="roster-form"><div class="roster-header"><span style="text-align:left">GIOCATORE</span><span>RUOLO PARTITA</span><span>CONV.</span><span>PRES.</span><span>🟨</span><span>🟥</span></div>${players.map(p=>{const l=stored.get(p.id)||{};const keeper=matchKeeper({...l,playerId:p.id},seasonId);const goals=goalParts(l);return `<div class="roster-entry ${one(l.called)?'is-called':''}" data-player-id="${esc(p.id)}" data-keeper="${keeper?1:0}"><span class="player-label">${jersey(kitForMatch(p,keeper,seasonId),false,keeper)} ${esc(name(p))}${p.status==='INFORTUNATO'?'<small> · INFORTUNATO</small>':''}</span><select class="match-role-select" data-line="matchRole" aria-label="Ruolo in partita di ${esc(name(p))}"><option value="MOVIMENTO" ${!keeper?'selected':''}>Movimento</option><option value="PORTIERE" ${keeper?'selected':''}>🧤 Portiere</option></select><input type="checkbox" data-line="called" ${one(l.called)?'checked':''} aria-label="Convocato ${esc(name(p))}"><input type="checkbox" data-line="played" ${one(l.played)?'checked':''} aria-label="Presenza ${esc(name(p))}">${['goals','assists','yellow','red'].map(k=>`<input type="${k==='goals'||k==='assists'?'hidden':'number'}" data-line="${k}" value="${k==='goals'?(keeper?goals.conceded:goals.scored):positiveInt(l[k])}" min="0" max="${k==='yellow'?2:k==='red'?1:99}" step="1" ${one(l.played)?'':'disabled'} aria-label="${k==='goals'&&keeper?'Gol subiti':statLabels[k]} ${esc(name(p))}">`).join('')}</div>`}).join('')}</div>${!players.length?'<p class="notice">Non ci sono giocatori tesserati in questa stagione: aggiungili dalla Rosa.</p>':''}`;
  }
  function goalEditorInitial(m){
    if(!m)return [];
    const stored=(state.data.goalEvents||[]).filter(x=>x.matchId===m.id);
    if(stored.length)return stored.map(g=>({type:g.type,scorerId:g.scorerId,assistId:g.assistId}));
    // Transizione senza inventare l'associazione dei vecchi assist.
    const out=[];
    for(const l of state.data.lineups.filter(l=>l.matchId===m.id))for(let i=0;i<goalParts(l).scored;i++)out.push({type:'GOL',scorerId:l.playerId,assistId:''});
    for(let i=0;i<positiveInt(m.ownGoalsFor);i++)out.push({type:'AUTOGOL',scorerId:'',assistId:''});
    while(out.length<positiveInt(m.goalsFor))out.push({type:'SCONOSCIUTO',scorerId:'',assistId:''});
    return out.slice(0,positiveInt(m.goalsFor));
  }
  function readGoalEditor(){
    return [...document.querySelectorAll('#goal-events .goal-entry')].map(row=>({
      type:row.querySelector('[data-goal-scorer]').value==='__own__'?'AUTOGOL':row.querySelector('[data-goal-scorer]').value==='__unknown__'?'SCONOSCIUTO':'GOL',
      scorerId:['__own__','__unknown__'].includes(row.querySelector('[data-goal-scorer]').value)?'':row.querySelector('[data-goal-scorer]').value,
      assistId:row.querySelector('[data-goal-assist]').value
    }));
  }
  function drawGoalEditor(items){
    const form=$('#match-form'),box=$('#goal-events');if(!form||!box)return;
    const total=Math.min(99,positiveInt(form.querySelector('[name="goalsFor"]').value));
    const sid=form.querySelector('[name="seasonId"]').value;
    const players=playersInSeason(sid),ids=new Set(players.map(p=>p.id));
    const existing=state.data.matches.find(m=>m.id===form.dataset.editId);
    if(existing)for(const l of state.data.lineups.filter(l=>l.matchId===existing.id)){
      if(!ids.has(l.playerId)){const p=state.data.players.find(p=>p.id===l.playerId);if(p)players.push(seasonPlayer(p,sid));ids.add(l.playerId);}
    }
    const roster=players.sort((a,b)=>num(a.number)-num(b.number));
    const option=p=>`<option value="${esc(p.id)}">${esc(name(p))} · #${esc(p.number)}</option>`;
    box.innerHTML=Array.from({length:total},(_,i)=>{
      const old=items[i]||{type:'',scorerId:'',assistId:''},key=old.type==='AUTOGOL'?'__own__':old.type==='SCONOSCIUTO'?'__unknown__':old.scorerId||'';
      return `<div class="goal-entry"><span class="goal-order">⚽ Gol ${i+1}</span><label>Marcatore<select class="form-control" data-goal-scorer aria-label="Marcatore gol ${i+1}"><option value="">Seleziona marcatore</option><option value="__own__">Autogol a favore</option><option value="__unknown__">Marcatore non indicato</option>${roster.map(option).join('')}</select></label><label>Assist (facoltativo)<select class="form-control" data-goal-assist aria-label="Assist gol ${i+1}"><option value="">Nessun assist</option>${roster.map(option).join('')}</select></label></div>`;
    }).join('')||'<p class="form-guide">Nessun gol segnato dagli Expats in questa partita.</p>';
    [...box.querySelectorAll('.goal-entry')].forEach((row,i)=>{
      const old=items[i]||{},sc=row.querySelector('[data-goal-scorer]'),as=row.querySelector('[data-goal-assist]');
      const key=old.type==='AUTOGOL'?'__own__':old.type==='SCONOSCIUTO'?'__unknown__':old.scorerId||'';
      if([...sc.options].some(o=>o.value===key))sc.value=key;
      if([...as.options].some(o=>o.value===old.assistId))as.value=old.assistId||'';
    });
    const count=readGoalEditor().filter(g=>g.type==='AUTOGOL').length;
    form.querySelector('[name="ownGoalsFor"]').value=String(count);
    const label=$('#goal-events-count');if(label)label.textContent=`${total} ${total===1?'rete':'reti'} da associare`;
  }
  function collectGoalEditor(lineup){
    const f=$('#match-form'),result=readGoalEditor(),total=positiveInt(f.querySelector('[name="goalsFor"]').value);
    if(result.length!==total)throw new Error('La quantità di reti non coincide con il risultato.');
    const all=new Map(lineup.map(l=>[l.playerId,l]));
    for(const [index,g] of result.entries()){
      if(g.type==='GOL'&&!g.scorerId)throw new Error(`Seleziona il marcatore del gol ${index+1}, oppure indica Autogol / Non indicato.`);
      if(g.type!=='GOL'&&g.assistId)throw new Error(`Il gol ${index+1} non può avere un assist senza un marcatore.`);
      if(g.assistId===g.scorerId && g.assistId)throw new Error(`Gol ${index+1}: marcatore e assistman devono essere persone diverse.`);
      for(const id of [g.scorerId,g.assistId].filter(Boolean)){
        const l=all.get(id);
        if(!l)throw new Error(`Gol ${index+1}: calciatore non nella distinta.`);
        if(!l.played||!l.called)throw new Error(`Gol ${index+1}: il marcatore e chi fornisce l'assist devono risultare convocati e presenti.`);
      }
      if(g.type==='GOL')all.get(g.scorerId).goalsFor++;
      if(g.assistId)all.get(g.assistId).assists++;
    }
    for(const l of lineup)l.goals=l.goalsFor-l.goalsConceded;
    return result;
  }
  function matchForm(matchId='') {
    if(!editor()){toast('Accedi con Google per registrare o modificare una partita.',true);return;}
    const m=state.data.matches.find(x=>x.id===matchId);
    const sid=m?.seasonId||state.seasonId;
    const season=state.data.seasons.find(s=>s.id===sid)||activeSeason();
    // Default: per le stagioni importate le statistiche sono normalmente già presenti nel Pregresso.
    // L'utente può attivare/disattivare il flag in qualunque stagione.
    const isHistorical=seasonIsHistorical(sid)&&state.data.baseline.some(b=>b.seasonId===sid&&keys.some(k=>positiveInt(b[k])>0));
    const excludeStats=m?!!m.noStats:isHistorical;
    const body=`<form id="match-form" data-edit-id="${esc(matchId)}"><div class="field-grid"><div class="field"><label>Data partita *</label><input class="form-control" type="date" name="date" required value="${esc(m?.date||[new Date().getFullYear(),String(new Date().getMonth()+1).padStart(2,'0'),String(new Date().getDate()).padStart(2,'0')].join('-'))}"></div><div class="field"><label>Stagione *</label><input type="hidden" name="seasonId" value="${esc(sid)}"><input class="form-control" readonly value="${esc(season.name)}"></div>
      <div class="field full"><label>Avversario *</label><input class="form-control" name="opponent" required maxlength="120" placeholder="Nome squadra avversaria" value="${esc(m?.opponent||'')}"></div>
      <div class="field"><label>Campo</label><select class="form-control" name="venue"><option value="C" ${m?.venue!=='T'?'selected':''}>Casa</option><option value="T" ${m?.venue==='T'?'selected':''}>Trasferta</option></select></div>
      <div class="field"><label>Competizione</label><input class="form-control" name="competition" placeholder="Campionato" maxlength="100" value="${esc(m?.competition||'')}"></div>
      <div class="field"><label>Gol Expats F.C. *</label><input class="form-control" type="number" name="goalsFor" min="0" max="99" step="1" value="${m?.goalsFor??0}" required></div>
      <div class="field"><label>Gol avversario *</label><input class="form-control" type="number" name="goalsAgainst" min="0" max="99" step="1" value="${m?.goalsAgainst??0}" required></div>
      <input type="hidden" name="ownGoalsFor" value="${m?.ownGoalsFor??0}"><div class="field full goal-editor-field"><div class="goal-editor-heading"><label>⚽ Reti Expats e assist, uno per ogni gol</label><span id="goal-events-count"></span></div><p class="form-guide">Inserisci prima il risultato, poi seleziona il marcatore di ogni rete e l’eventuale assist. Per un autogol scegli “Autogol a favore”.</p><div id="goal-events" class="goal-editor-list"></div></div>
      <div class="field full"><label>Note partita</label><textarea class="form-control" name="notes" rows="2" maxlength="1000">${esc(m?.notes||'')}</textarea></div>
      <div class="field full"><label>Distinta giocatori</label><small>✓ Convocato = convocazione. ✓ Presenza = giocatore sceso in campo. I gol e gli assist si inseriscono sopra, rete per rete; qui registri convocazioni, presenze, gialli e rossi.</small>${lineupEditor(m,sid)}<div id="keeper-allocation" class="keeper-allocation" aria-live="polite"></div></div>
      <div class="field full"><label class="history-option"><input type="checkbox" name="noStats" ${excludeStats?'checked':''}> <span><strong>Non aggiornare le statistiche dei giocatori</strong><small>Attivo: salva partita e distinta senza sommare convocazioni, presenze, gol, assist e cartellini. Disattivo: conteggia la distinta. Il risultato della squadra e le partite giocate si aggiornano sempre. Non modifica il Pregresso.</small></span></label></div>
      </div></form>`;
    modal(m?'Modifica partita e distinta':'Registra nuova partita',body,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="save-match">${m?'Salva modifiche e distinta':'Salva partita e distinta'}</button>`,true);
    syncKeeperGoals();
    drawGoalEditor(goalEditorInitial(m));
    updateLineupSummary();
  }
  function matchDetail(id) {
    const m=state.data.matches.find(m=>m.id===id);if(!m)return;
    const lines=state.data.lineups.filter(l=>l.matchId===id).sort((a,b)=>num(seasonPlayer(state.data.players.find(p=>p.id===a.playerId),m.seasonId)?.number)-num(seasonPlayer(state.data.players.find(p=>p.id===b.playerId),m.seasonId)?.number));
    const f=fixture(m);
    // Assist e marcatori sono quelli della nostra distinta, non del widget esterno.
    // Anche le distinte escluse dalle statistiche stagionali mostrano gli eventi registrati.
    const matchContributors = (kind) => lines.map(l=>{
      const player=state.data.players.find(p=>p.id===l.playerId);
      const count=kind==='assists'?positiveInt(l.assists):goalParts(l).scored;
      return player&&count>0?{name:name(player),count}:null;
    }).filter(Boolean);
    const contributorsSection=(title,items,icon)=>`<section class="match-contributors-block"><h4>${icon} ${title}</h4>${items.length?`<div class="match-contributors-list">${items.map(x=>`<span class="match-contributor">${esc(x.name)} <strong>${x.count}</strong></span>`).join('')}</div>`:'<p class="match-contributors-empty">Nessun dato inserito nella distinta</p>'}</section>`;
    const contributors=lines.length?`<div class="match-contributors">${contributorsSection('Marcatori',matchContributors('goals'),'⚽')}${contributorsSection('Assist',matchContributors('assists'),'🎯')}</div>`:'';
    const body=`<div class="eyebrow">${localeDate(m.date)} · ${esc(m.competition||'Partita')}</div><h3 class="page-title" style="font-size:27px">${esc(f.home)} <span class="muted">vs</span> ${esc(f.away)} <span class="accent-green">${f.homeGoals} — ${f.awayGoals}</span></h3><p class="page-subtitle">${m.venue==='T'?'Trasferta':'Casa'} · ${resultLabel(matchResult(m))}</p>${positiveInt(m.ownGoalsFor)?`<p class="modal-explainer">⚽ Autogol a favore: <strong>${positiveInt(m.ownGoalsFor)}</strong> (non assegnati ai marcatori).</p>`:''}${m.notes?`<p class="modal-explainer">${esc(m.notes)}</p>`:''}${m.noStats?'<p class="notice">Questa distinta è archiviata ma NON contribuisce alle statistiche dei giocatori.</p>':''}${(state.data.goalEvents||[]).some(g=>g.matchId===m.id)?`<h3 class="panel-title">Gol e assist per rete</h3>${matchEventSummary(m)}`:contributors}<hr class="soft-rule"><h3 class="panel-title">Distinta e statistiche</h3><div class="table-shell mt-20"><table class="data-table" style="min-width:560px"><thead><tr><th>Giocatore</th><th>Ruolo partita</th><th>Conv.</th><th>Pres.</th><th>Gol</th><th>Assist</th><th>Gialli</th><th>Rossi</th></tr></thead><tbody>${lines.map(l=>{const p=state.data.players.find(p=>p.id===l.playerId);return `<tr><td>${esc(p?name(p):'Giocatore non trovato')}</td><td>${matchKeeper(l,m.seasonId)?'🧤 Portiere':'Movimento'}</td><td>${one(l.called)?'✓':'—'}</td><td>${one(l.played)?'✓':'—'}</td><td>${goalText(l)}</td><td>${positiveInt(l.assists)}</td><td>${positiveInt(l.yellow)}</td><td>${positiveInt(l.red)}</td></tr>`}).join('')}</tbody></table></div>${!lines.length?'<p class="form-guide">Nessuna distinta presente per questa partita. Puoi aggiungerla con Modifica partita e distinta.</p>':''}`;
    modal(`Partita contro ${m.opponent}`,body,`<button class="btn btn-secondary" data-action="close-modal">Chiudi</button><button class="btn btn-primary only-editor" data-action="edit-match" data-id="${esc(m.id)}">Modifica partita e distinta</button>${canManageFormation()?`<button class="btn btn-secondary" data-action="match-formation" data-id="${esc(m.id)}">⚽ Formazione partita</button>`:''}${canDeleteMatch()?`<button class="btn btn-danger" data-action="delete-match" data-id="${esc(m.id)}">✕ Elimina partita</button>`:''}`,true);
  }
  function deleteMatchConfirm(matchId) {
    if(!canDeleteMatch()||state.busy||state.inlineSaving){
      toast('La cancellazione è riservata all’account amministratore Google.',true);return;
    }
    const m=state.data.matches.find(x=>x.id===matchId);
    if(!m)return toast('Partita non trovata. Aggiorna i dati.',true);
    const f=fixture(m),lineups=state.data.lineups.filter(l=>l.matchId===m.id);
    const body=`<div class="delete-match-summary">
      <p><strong>${esc(f.home)} vs ${esc(f.away)}</strong> · ${f.homeGoals} : ${f.awayGoals}</p>
      <p>${esc(localeDate(m.date))} · ${esc(state.data.seasons.find(s=>s.id===m.seasonId)?.name||m.seasonId)}</p>
      <p>Verranno eliminate <strong>la partita</strong> e <strong>${lineups.length} righe della distinta</strong>.
      Partite giocate, risultati, gol di squadra e autogol saranno ricalcolati. ${m.noStats?'La distinta non contribuiva già alle statistiche dei giocatori, quindi i loro totali rimarranno invariati.':'Le statistiche dei giocatori saranno ricalcolate rimuovendo il contributo di questa distinta.'}</p>
      <p>Il foglio Pregresso non verrà modificato.</p>
      <p>Questa operazione non è annullabile dall’app. Fai una copia del Google Sheet se vuoi conservarne una traccia.</p>
    </div><label class="delete-match-check"><input type="checkbox" id="confirm-match-deletion"><span>Confermo di voler eliminare definitivamente questa partita e la sua distinta.</span></label>`;
    modal('Elimina definitivamente la partita?',body,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-danger" id="confirm-delete-match-btn" data-action="confirm-delete-match" data-id="${esc(m.id)}" disabled>Elimina definitivamente</button>`);
  }
  // Un'unica richiesta batchUpdate elimina il risultato e tutte le sue distinte.
  // L'eliminazione è atomica e rimuove partita e distinta. I conteggi individuali
  // escludono già le partite noStats; il Pregresso non si modifica mai.
  async function deleteMatch(matchId) {
    if(!$('#confirm-match-deletion')?.checked){toast('Conferma la cancellazione della partita.',true);return;}
    if(state.busy||state.inlineSaving)return;
    try {await requireMatchAdmin();}catch(e){toast(safeError(e),true);return;}
    state.formationCleanupWarning='';
    const old=state.data.matches.find(m=>m.id===matchId);
    if(!old){toast('Partita non trovata. Ricarica la pagina.',true);return;}
    const oldLines=state.data.lineups.filter(l=>l.matchId===matchId);
    const oldGoals=(state.data.goalEvents||[]).filter(g=>g.matchId===matchId);
    const oldSignature=JSON.stringify({match:old,lineups:oldLines,goalEvents:oldGoals});
    const saved=await withBusy(async()=>{
      // Lettura fresca prima di cancellare righe per prevenire indici obsoleti.
      const fresh=await loadPrivate();
      const match=fresh.matches.find(m=>m.id===matchId);
      const lines=fresh.lineups.filter(l=>l.matchId===matchId);
      const goalRows=(fresh.goalEvents||[]).filter(e=>e.matchId===matchId);
      if(!match || JSON.stringify({match,lineups:lines,goalEvents:goalRows})!==oldSignature)
        throw new Error('La partita o la distinta sono cambiate su Drive. Aggiorna la pagina e riprova.');
      const matchSheet=state.sheetIds.Partite,lineupSheet=state.sheetIds.Distinte;
      if(matchSheet===undefined||lineupSheet===undefined)throw new Error('Schede Partite/Distinte non trovate.');
      const rowDelete=(sheetId,row)=>({deleteDimension:{range:{sheetId,dimension:'ROWS',startIndex:row-1,endIndex:row}}});
      const requests=[...lines].sort((a,b)=>b._row-a._row).map(l=>rowDelete(lineupSheet,l._row));
      for(const g of goalRows.sort((a,b)=>b._row-a._row))requests.push(rowDelete(state.sheetIds.EventiGol,g._row));
      requests.push(rowDelete(matchSheet,match._row));
      await googleAPI(':batchUpdate',{method:'POST',body:JSON.stringify({requests})});
      // I due documenti non condividono una transazione. Prima il risultato, poi il privato.
      try{await removePrivateMatchFormations(matchId);}catch(err){console.warn('Pulizia formazioni private:',safeError(err));state.formationCleanupWarning='Partita eliminata; pulizia formazioni private da completare. Esegui expatsPulisciFormazioniOrfaneV141 in Apps Script.';}
      // Aggiorna anche lo stato locale in caso di errore temporaneo del reload.
      state.data.matches=state.data.matches.filter(m=>m.id!==matchId);
      state.data.lineups=state.data.lineups.filter(l=>l.matchId!==matchId);
      state.data.matchFormations=(state.data.matchFormations||[]).filter(f=>f.matchId!==matchId);
      state.data.formationsArchive=(state.data.formationsArchive||[]).filter(f=>f.matchId!==matchId);
      state.data.goalEvents=(state.data.goalEvents||[]).filter(g=>g.matchId!==matchId);
    });
    if(saved){if(state.formationMatchId===matchId){state.formationMatchId='';state.formationRecordId='';state.formationNew=false;state.formationDraft=null;}state.seasonId=old.seasonId;navigate('matches');toast(state.formationCleanupWarning||'Partita e relativa distinta eliminate. Statistiche aggiornate.',!!state.formationCleanupWarning);}
  }
  function editMatchForm(matchId) { matchForm(matchId); }
  function baselineForm(playerId) {
    if(!editor())return;
    const p=seasonPlayer(state.data.players.find(x=>x.id===playerId),state.seasonId);if(!p)return;
    const season=activeSeason();
    const st=statsForSeason(season.id).find(x=>x.id===playerId);
    const detail=state.data.lineups.filter(l=>l.playerId===playerId && state.data.matches.some(m=>m.id===l.matchId&&m.seasonId===season.id&&!m.noStats));
    const counted=Object.fromEntries(['called','played','goalsFor','goalsConceded','assists','yellow','red'].map(k=>[k,detail.reduce((sum,l)=>sum+(k==='goalsFor'?goalParts(l).scored:k==='goalsConceded'?goalParts(l).conceded:lineupStat(l,k,playerId)),0)]));
    const labels={called:'Convocazioni',played:'Presenze',goalsFor:'Gol segnati',goalsConceded:'Gol subiti',assists:'Assist',yellow:'Gialli',red:'Rossi'};
    const body=`<form id="baseline-form"><p class="modal-explainer">Imposta i TOTALI di ${esc(name(p))} nella stagione <strong>${esc(season.name)}</strong>. Verranno considerati soltanto i contributi delle partite con le statistiche abilitate; le distinte contrassegnate «Non aggiornare le statistiche» sono escluse.</p><div class="field-grid">${Object.keys(labels).map(k=>`<div class="field"><label>${labels[k]} (di cui ${counted[k]} già registrati)</label><input class="form-control" name="${k}" type="number" min="${counted[k]}" max="9999" value="${st[k]}" required></div>`).join('')}</div></form>`;
    modal('Correggi statistiche · '+name(p),body,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="save-baseline" data-id="${esc(playerId)}">Salva totali</button>`);
  }
  function importResultsForm() {
    if(!editor())return;
    const body=`<div class="modal-explainer">Importa <strong>solo i risultati</strong> storici, senza modificare convocazioni, presenze, gol e assist individuali già aggregati nel pregresso. Le partite duplicate (stessa stagione, data, avversario e campo) saranno scartate.</div><div class="field-grid"><div class="field full"><label>Stagione destinazione</label><select class="form-control" id="import-season">${state.data.seasons.map(s=>`<option value="${esc(s.id)}" ${s.id===state.seasonId?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div><div class="field full"><label>Carica CSV (.csv o .txt)</label><input id="csv-file" type="file" accept=".csv,.txt,text/csv,text/plain" class="form-control"></div><div class="field full"><label>Oppure incolla il CSV (intestazione inclusa)</label><textarea id="csv-paste" class="form-control csv-input" rows="9" placeholder="Data;Avversario;Campo;GolFatti;GolSubiti;Competizione;Note;AutogolFavore&#10;2025-09-20;Avversari FC;C;3;1;Campionato;;1"></textarea></div></div><p class="form-guide">Colonne obbligatorie: Data (AAAA-MM-GG o GG/MM/AAAA), Avversario, Campo (C/T), GolFatti, GolSubiti. Competizione, Note e AutogolFavore facoltative. Gli autogol non possono superare i gol fatti. Separatore punto e virgola oppure virgola. Usa il pulsante di verifica per controllare i dati prima di importarli.</p><div id="import-preview" aria-live="polite"></div>`;
    modal('Importa risultati storici',body,`<button class="btn btn-secondary" data-action="download-template">↓ Modello CSV</button><button class="btn btn-secondary" data-action="preview-import">Verifica dati</button><button class="btn btn-primary" id="execute-import" data-action="execute-import" disabled>Importa su Drive</button>`,true);
  }
  function parseCSV(text) {
    const src=String(text||'').replace(/^\uFEFF/,'').trim();
    if(!src)throw new Error('Seleziona un file CSV o incolla i risultati.');
    const first=src.split(/\r?\n/,1)[0];
    const delim=(first.match(/;/g)||[]).length>=(first.match(/,/g)||[]).length?';':',';
    let arr=[],row=[],field='',quoted=false;
    for(let i=0;i<src.length;i++){
      const ch=src[i];
      if(ch==='"') {if(quoted&&src[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
      else if(ch===delim&&!quoted){row.push(field.trim());field='';}
      else if((ch==='\r'||ch==='\n')&&!quoted){if(ch==='\r'&&src[i+1]==='\n')i++;row.push(field.trim());if(row.some(v=>v))arr.push(row);row=[];field='';}
      else field+=ch;
    }
    if(quoted)throw new Error('Virgolette non chiuse nel CSV.');
    row.push(field.trim());if(row.some(v=>v))arr.push(row);
    if(arr.length<2)throw new Error('Inserisci intestazione e almeno un risultato.');
    const canon=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
    const headers=arr.shift().map(canon);
    const needed={date:['data','date'],opponent:['avversario','opponent','squadra'],venue:['campo','venue','casatrasferta'],goalsFor:['golfatti','golsegnati','gf','goalsfor'],goalsAgainst:['golsubiti','gs','goalsagainst']};
    const optional={competition:['competizione','torneo','campionato'],notes:['note','notes'],ownGoalsFor:['autogolfavore','autogolfatti','autogolafavore','ownGoalsFor'.toLowerCase()]};
    const cols={};
    for(const [key,aliases] of Object.entries({...needed,...optional})) {
      cols[key]=headers.findIndex(h=>aliases.includes(h));
      if(key in needed && cols[key]<0)throw new Error('Intestazione mancante: '+aliases[0]);
    }
    const isValidDate=t=>/^\d{4}-\d{2}-\d{2}$/.test(t)&&!Number.isNaN(Date.parse(t))&&new Date(t+'T12:00:00Z').toISOString().startsWith(t);
    return arr.map((r,i)=>{
      const data=padDate(r[cols.date]), opp=String(r[cols.opponent]||'').trim(),venue=String(r[cols.venue]||'').toUpperCase().trim();
      const gf=String(r[cols.goalsFor]??'').trim(),ga=String(r[cols.goalsAgainst]??'').trim();
      if(!isValidDate(data)||!opp||!['C','T'].includes(venue)||!/^\d{1,2}$/.test(gf)||!/^\d{1,2}$/.test(ga))throw new Error('Riga CSV '+(i+2)+' non valida (data, avversario, C/T o gol).');
      const rawOwn=cols.ownGoalsFor<0?'0':String(r[cols.ownGoalsFor]??'').trim()||'0';
      if(!/^\d{1,2}$/.test(rawOwn)||Number(rawOwn)>Number(gf))throw new Error('Riga CSV '+(i+2)+': autogol a favore non validi.');
      return {date:data,opponent:opp,venue,goalsFor:Number(gf),goalsAgainst:Number(ga),competition:cols.competition<0?'':String(r[cols.competition]||'').trim(),notes:cols.notes<0?'':String(r[cols.notes]||'').trim(),ownGoalsFor:Number(rawOwn)};
    });
  }
  const matchIdentity=(sid,m)=>[sid,m.date,String(m.opponent).trim().toLocaleLowerCase('it'),m.venue].join('|');
  function checkedImport() {
    const sid=$('#import-season')?.value;
    const rows=parseCSV($('#csv-paste').value);
    if(rows.length>1000)throw new Error('Massimo 1000 partite per importazione.');
    const exists=new Set(state.data.matches.map(m=>matchIdentity(m.seasonId,m))),unique=new Set();
    const result=[],duplicates=[];
    for(const r of rows){const key=matchIdentity(sid,r);if(exists.has(key)||unique.has(key))duplicates.push(r);else{unique.add(key);result.push(r);}}
    return {sid,rows:result,duplicates};
  }
  function previewImport() {
    const holder=$('#import-preview');if(!holder)return;
    try{
      const parsed=checkedImport();state.importPreview=parsed;
      $('#execute-import').disabled=!parsed.rows.length;
      holder.innerHTML=`<div class="import-summary"><strong>${parsed.rows.length} partite da importare</strong> · ${parsed.duplicates.length} duplicate ignorate</div><div class="table-shell"><table class="data-table"><thead><tr><th>Data</th><th>Avversario</th><th>Campo</th><th>Risultato (Casa–Trasferta)</th><th>Autogol a favore</th></tr></thead><tbody>${parsed.rows.slice(0,8).map(r=>`<tr><td>${esc(localeDate(r.date))}</td><td>${esc(r.opponent)}</td><td>${r.venue}</td><td>${r.venue==='T'?r.goalsAgainst:r.goalsFor} – ${r.venue==='T'?r.goalsFor:r.goalsAgainst}</td><td>${positiveInt(r.ownGoalsFor)}</td></tr>`).join('')}</tbody></table></div>`;
    }catch(error){state.importPreview=null;$('#execute-import').disabled=true;holder.textContent=safeError(error);holder.className='import-error';}
  }
  function downloadTemplate() {
    const text='\uFEFFData;Avversario;Campo;GolFatti;GolSubiti;Competizione;Note;AutogolFavore\r\n2025-09-20;Esempio FC;C;3;1;Campionato;;1\r\n';
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
    const a=el('a',{href:url,download:'expats-fc-modello-risultati.csv'});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function exportCSV() {
    const fields=['number','keeperNumber','firstName','lastName','status','role',...(isAfterFirstSeason(state.seasonId)?['seasons']:[]),'called','played','goals','assists','yellow','red'];
    const labels=['N° progressivo','Maglia','Maglia portiere','Nome','Cognome','Stato','Ruolo',...(isAfterFirstSeason(state.seasonId)?['Stagioni']:[]),'Convocazioni','Presenze','Gol','Assist','Gialli','Rossi'];
    const escapeCSV = (v) => {
      let s=String(v ?? '');
      // Evita l'iniezione di formule nei programmi di calcolo.
      if (/^[\s]*[=+@\-\t\r]/.test(s) && isNaN(Number(s))) s="'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    };
    const rows=[labels,...playerRows().map((p,i)=>[i+1,...fields.map(k=>k==='seasons'?seasonsPlayed(p.id):k==='role'?rolesText(p.role):k==='goals'?rosterGoalText(p):p[k])])];
    const csv='\ufeff'+rows.map(row=>row.map(escapeCSV).join(';')).join('\r\n');
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=el('a',{href:url,download:`expats-fc-${state.seasonId}-v1.33.csv`});
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);toast('Classifica esportata in CSV.');
  }
  // --- Google Drive: lettura pubblica via Google Visualization JSONP ---
  function gvizSheet(sheet) {
    const id=CFG.spreadsheetId;
    return new Promise((resolve,reject)=>{
      const cb='expats_gviz_'+sheet.toLowerCase()+'_'+Math.random().toString(36).slice(2,9);
      const script=document.createElement('script');let finished=false;
      const done=(error,result)=>{if(finished)return;finished=true;clearTimeout(timer);script.remove();delete window[cb];error?reject(error):resolve(result);};
      window[cb]=result=>{
        if(result?.status==='error') {done(new Error(result.errors?.[0]?.detailed_message||`Errore in ${sheet}`));return;}
        const rows=(result?.table?.rows||[]).map(r=>(r.c||[]).map(c=>c?.v??''));
        done(null,rows);
      };
      const tqx=encodeURIComponent('out:json;responseHandler:'+cb);
      script.src=`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?sheet=${encodeURIComponent(sheet)}&headers=1&tqx=${tqx}&tq=${encodeURIComponent('select *')}&_=${Date.now()}`;
      script.onerror=()=>done(new Error(`Impossibile leggere ${sheet}: il foglio deve essere condiviso pubblicamente in visualizzazione.`));
      const timer=setTimeout(()=>done(new Error(`Timeout nella lettura di ${sheet}`)),14000);
      document.head.append(script);
    });
  }
  async function googleAPI(path,options={}) {
    if(!state.token||state.tokenExpiresAt<=Date.now()){if(state.token){clearPrivateSession();render();}throw new Error('Sessione scaduta: riconnetti Google.');}
    const requestToken=state.token;
    const url=`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(options.spreadsheetId||CFG.spreadsheetId)}${path}`;
    const res=await fetch(url,{...options,headers:{Authorization:`Bearer ${requestToken}`,...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}});
    const body=await res.json().catch(()=>({}));
    if(!res.ok) {
      if(res.status===401&&state.token===requestToken){clearPrivateSession();render();}
      throw new Error(body.error?.message||`Errore Google Sheets HTTP ${res.status}`);
    }
    return body;
  }
  // Questo secondo spreadsheet NON è pubblicato e NON viene mai caricato via GViz.
  async function loadAthletePrivate(){
    if(!canManageFormation() || !CFG.athletesSpreadsheetId||CFG.athletesSpreadsheetId===CFG.spreadsheetId)return;
    const token=state.token;
    const response=await googleAPI(`/values/${encodeURIComponent("'DatiAtleti'!A:E")}?valueRenderOption=UNFORMATTED_VALUE`,{spreadsheetId:CFG.athletesSpreadsheetId});
    if(token!==state.token||!canManageFormation())return;
    const rows=response.values||[];
    if(rows[0]?.join('|')!=='StagioneID|GiocatoreID|ScadenzaCertificato|CSIRegolare|AggiornatoIl')throw new Error('Il foglio privato DatiAtleti non ha le intestazioni previste.');
    state.athleteRecords=rows.slice(1).map((r,i)=>({seasonId:String(r[0]||''),playerId:String(r[1]||''),expiry:padDate(r[2]),csi:one(r[3]),updatedAt:String(r[4]||''),_row:i+2})).filter(r=>r.seasonId&&r.playerId);
    state.athleteReady=true;state.athleteError='';
  }
  function renderAthletes(){
    const records=state.athleteRecords||[], season=state.seasonId;
    const rows=playersInSeason(season).sort((a,b)=>name(a).localeCompare(name(b),'it'));
    const configured=!!CFG.athletesSpreadsheetId;
    const info=!configured?'<div class="status-banner">Configura <strong>athletesSpreadsheetId</strong> nel tuo config.js dopo aver eseguito aggiornaDatabaseV133(). Nessuna data medica viene salvata nel foglio pubblico.</div>':
      !state.athleteReady?`<div class="status-banner">Impossibile leggere il foglio privato. ${esc(state.athleteError||'Controlla gli accessi Google.')}</div>`:'';
    return intro('SOLO AMMINISTRATORE','Dati Atleti','Scadenze certificati medici e tesseramento CSI per la stagione selezionata.')+info+
    `<div class="panel athlete-panel"><div class="panel-heading"><div><h2 class="panel-title">Idoneità e tesseramento · ${esc(activeSeason().name)}</h2><span class="panel-caption">Informazioni riservate: pubblicamente è mostrato soltanto lo stato automatico, non la data del certificato.</span></div></div>
    <div class="table-shell"><table class="data-table athlete-table"><thead><tr><th>Giocatore</th><th>Scadenza certificato</th><th>CSI regolare</th><th>Stato calcolato</th><th></th></tr></thead><tbody>
    ${rows.map(p=>{const r=records.find(x=>x.seasonId===season&&x.playerId===p.id);const expired=r?.expiry&&r.expiry<athleteToday();const id=r?calculateAutomaticStatus(r):'';return `<tr class="athlete-row" data-athlete="${esc(p.id)}"><td><strong>${esc(name(p))}</strong><small>#${esc(p.number)}</small></td><td><input type="date" data-athlete-expiry class="form-control" value="${esc(r?.expiry||'')}" ${!configured||!state.athleteReady?'disabled':''} aria-label="Scadenza certificato ${esc(name(p))}"></td><td><label class="athlete-flag"><input type="checkbox" data-athlete-csi ${r?.csi?'checked':''} ${!configured||!state.athleteReady?'disabled':''}><span>${r?.csi?'Sì':'No'}</span></label></td><td>${r?(id?statusBadge(id):`<span class="chip ${!r.expiry?'neutral':'success'}">${r.expiry?'Regolare':'Cert. da verificare'}</span>`):'<span class="chip neutral">Non compilato</span>'}${expired?'<small>Certificato scaduto</small>':''}</td><td><button type="button" class="btn btn-primary btn-small" data-action="save-athlete" data-id="${esc(p.id)}" ${!configured||!state.athleteReady?'disabled':''}>Salva</button></td></tr>`}).join('')}</tbody></table></div><p class="notice">La scadenza è considerata valida fino al giorno indicato. Se è scaduta, prevale “Cert. Med. Scaduto”; altrimenti, se CSI non è regolare, compare “Non Tesserato”. Se il CSI è regolare ma la data manca, compare “Cert. Med. Mancante”. Senza scheda nella stagione corrente compare “Non Verificato”. Gli stati manuali rimangono memorizzati e tornano visibili quando la posizione è regolare. Le date non vengono pubblicate.</p></div>`;
  }
  async function saveAthlete(playerId){
    if(!canManageFormation())throw new Error('Operazione riservata all’amministratore.');
    await requireMatchAdmin();
    if(state.busy)throw new Error('È già in corso un salvataggio.');
    if(!CFG.athletesSpreadsheetId || !state.athleteReady)throw new Error('Configura il foglio privato Dati Atleti.');
    const row=document.querySelector(`.athlete-row[data-athlete="${CSS.escape(playerId)}"]`);if(!row)throw new Error('Giocatore non trovato.');
    const expiry=row.querySelector('[data-athlete-expiry]').value;
    if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry))throw new Error('Data certificato non valida.');
    const csi=row.querySelector('[data-athlete-csi]').checked;
    const idStatus=calculateAutomaticStatus({expiry,csi});
    if(csi&&!expiry&&!idStatus)throw new Error('Esegui la migrazione v1.41 per lo stato Cert. Med. Mancante.');
    if((expiry&&expiry<athleteToday()&&!athleteStatusId('medical'))||(!csi&&!athleteStatusId('csi')))throw new Error('Nella scheda Stati mancano “Cert. Med. Scaduto” oppure “Non Tesserato”.');
    const original=state.athleteRecords.find(r=>r.playerId===playerId&&r.seasonId===state.seasonId);
    const now=new Date().toISOString();
    const vals=[state.seasonId,playerId,expiry,csi?1:0,now];
    const sheet=`${encodeURIComponent("'DatiAtleti'")}`;
    const path=original?`/values/${sheet}!A${original._row}:E${original._row}?valueInputOption=RAW`:`/values/${sheet}!A:E:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
    const previous=state.data.eligibility.find(r=>r.seasonId===state.seasonId&&r.playerId===playerId);
    state.busy=true;
    const saveButton=row.querySelector('[data-action="save-athlete"]');if(saveButton)saveButton.disabled=true;
    try {
      await googleAPI(path,{spreadsheetId:CFG.athletesSpreadsheetId,method:original?'PUT':'POST',body:JSON.stringify({values:[vals]})});
      // Aggiorna SOLO la proiezione pubblica non sensibile; lo script giornaliero ripeterà la verifica.
      await writeAtomic([{sheet:'IdoneitaRosa',...(previous?{row:previous._row}:{}),rows:[[state.seasonId,playerId,idStatus,now]]}]);
      await refreshData();toast('Dati atleta salvati. Stato della rosa aggiornato.');
    } finally {state.busy=false;if(saveButton?.isConnected)saveButton.disabled=false;}
  }
  function decodeFormationArchive(fa){
    const str=x=>String(x??'').trim();
    return (fa||[]).map((r,i)=>{
      let slots={};
      try{
        const obj=JSON.parse(str(r[5])||'{}');
        if(obj&&typeof obj==='object'&&!Array.isArray(obj)){
          slots=Object.fromEntries(Object.entries(obj).filter(([k,v])=>/^(?:GK|A1|D[1-3]|M[1-3]|B[1-5])$/.test(k)&&typeof v==='string'));
          if(Array.isArray(obj._convocati))slots._convocati=[...new Set(obj._convocati.filter(id=>typeof id==='string'))];
          if(obj._rotation&&typeof obj._rotation==='object')slots._rotation=normalizeRotation(obj._rotation);
        }
      }catch(_){/* Righe storiche malformate non interrompono la lettura */}
      return {id:str(r[0]),seasonId:str(r[1]),matchId:str(r[2]),name:str(r[3])||'Formazione senza nome',module:str(r[4]),slots,updatedAt:str(r[6]),_row:i+2};
    }).filter(x=>x.id&&x.seasonId);
  }
  async function readFormationArchive(){
    if(!canManageFormation()||!CFG.formationsSpreadsheetId||CFG.formationsSpreadsheetId===CFG.spreadsheetId)throw new Error('Imposta formationsSpreadsheetId con un foglio distinto e privato.');
    const r=await googleAPI(`/values/${encodeURIComponent("'FormazioniArchivio'!A:G")}?valueRenderOption=UNFORMATTED_VALUE`,{spreadsheetId:CFG.formationsSpreadsheetId});
    if((r.values?.[0]||[]).join('|')!=='ID|StagioneID|PartitaID|Nome|Modulo|GiocatoriJSON|AggiornatoIl')throw new Error('Esegui aggiornaDatabaseV141().');
    return decodeFormationArchive((r.values||[]).slice(1));
  }
  async function loadFormationPrivate(){
    state.formationReady=false;state.formationError='';state.data.formationsArchive=[];
    if(!canManageFormation())return;
    const token=state.token;
    try{const records=await readFormationArchive();if(token!==state.token||!canManageFormation())return;state.data.formationsArchive=records.filter(f=>!f.matchId||state.data.matches.some(m=>m.id===f.matchId&&m.seasonId===f.seasonId));state.formationReady=true;}
    catch(err){state.formationError=safeError(err);}
  }
  async function removePrivateMatchFormations(matchId){
    const records=await readFormationArchive();const linked=records.filter(f=>f.matchId===matchId);
    if(!linked.length)return;
    const meta=await googleAPI('?fields=sheets(properties(sheetId,title))',{spreadsheetId:CFG.formationsSpreadsheetId});
    const sheetId=meta.sheets.find(s=>s.properties.title==='FormazioniArchivio').properties.sheetId;
    const requests=linked.sort((a,b)=>b._row-a._row).map(f=>({deleteDimension:{range:{sheetId,dimension:'ROWS',startIndex:f._row-1,endIndex:f._row}}}));
    await googleAPI(':batchUpdate',{spreadsheetId:CFG.formationsSpreadsheetId,method:'POST',body:JSON.stringify({requests})});
  }
  async function loadPrivate() {
    const query=new URLSearchParams();PUBLIC_SHEETS.forEach(s=>query.append('ranges',sheetRange(s)));
    query.set('valueRenderOption','UNFORMATTED_VALUE');
    const response=await googleAPI('/values:batchGet?'+query.toString());
    const ranges=SHEETS.map(s=>FORMATION_SHEETS.has(s)?{values:[]}:response.valueRanges?.[PUBLIC_SHEETS.indexOf(s)]||{values:[]});
    const expected=[
      [3,9,['RuoloPartita','GolFatti','GolSubiti']],
      [4,8,['GolFatti','GolSubiti']]
    ];
    expected.push([5,6,['NumeroMagliaPortiere']]);
    expected.push([8,0,['StagioneID','ImportID','Squadra','PG','V','N','P','GF','GS','Punti']]);
    expected.push([9,0,['StagioneID','ImportID','Giornata','Data','Casa','Trasferta','GolCasa','GolTrasferta']]);
    expected.push([10,0,['StagioneID','Tipo','URL','AggiornatoIl']]);
    expected.push([13,0,['ID','PartitaID','Ordine','MarcatoreID','AssistID','Tipo']]);
    expected.push([14,0,['StagioneID','GiocatoreID','StatoAutomatico','AggiornatoIl']]);
    expected.push([7,4,['Convocabile']]);
    state.schemaReady=expected.every(([index,start,columns])=>columns.every((v,i)=>String(ranges[index]?.values?.[0]?.[start+i]||'').trim()===v));
    if(!state.schemaReady)throw new Error('Il database richiede la migrazione v1.41: esegui aggiornaDatabaseV141 in Apps Script.');
    return decodeSheets(ranges.map(x=>(x.values||[]).slice(1)));
  }
  const publicCache=new Map();
  async function loadPublic(){
    const result=await Promise.allSettled(PUBLIC_SHEETS.map(s=>gvizSheet(s)));
    const failed=PUBLIC_SHEETS.filter((s,i)=>result[i].status==='rejected');
    const required=['Giocatori','Stagioni','Partite','Distinte','Pregresso','Tesseramenti','Ruoli','Stati','EventiGol','IdoneitaRosa'];
    // Evita di combinare metà statistiche nuove con metà statistiche vecchie.
    if(failed.some(s=>required.includes(s)))throw new Error('Dati sportivi non aggiornati: '+failed.join(', '));
    PUBLIC_SHEETS.forEach((s,i)=>{if(result[i].status==='fulfilled')publicCache.set(s,result[i].value);});
    state.publicWarnings=failed;
    return decodeSheets(SHEETS.map(s=>FORMATION_SHEETS.has(s)?[]:publicCache.get(s)||[]));
  }
  function decodeSheets(arrays) {
    const [p,s,m,l,b,t,rr,ss,cc,cp,cw,ff,fm,eg,ee,fa]=arrays;
    const trimmed=rows=>(rows||[]).filter(row=>row?.some(x=>String(x??'').trim()!==''));
    const str=x=>String(x??'').trim();
    const players=(p||[]).map((r,i)=>({id:str(r[0]),number:num(r[1]),firstName:str(r[2]),lastName:str(r[3]),status:str(r[4])||'ATTIVO',role:str(r[5]),notes:str(r[6]),_row:i+2})).filter(x=>x.id);
    const seasons=(s||[]).map((r,i)=>({id:str(r[0]),name:str(r[1]),start:padDate(r[2]),end:padDate(r[3]),_row:i+2})).filter(x=>x.id);
    if(!seasons.length)throw new Error('Il foglio Stagioni è vuoto. Esegui inizializzaDatabase() e importa almeno una stagione.');
    const matches=(m||[]).map((r,i)=>({id:str(r[0]),seasonId:str(r[1]),date:padDate(r[2]),opponent:str(r[3]),venue:str(r[4]),goalsFor:positiveInt(r[5]),goalsAgainst:positiveInt(r[6]),competition:str(r[7]),notes:str(r[8]),baselineAbsorbed:one(r[9]),ownGoalsFor:positiveInt(r[10]),noStats:one(r[11]),_row:i+2})).filter(x=>x.id);
    const lineups=(l||[]).map((r,i)=>({id:str(r[0]),matchId:str(r[1]),playerId:str(r[2]),called:one(r[3]),played:one(r[4]),goals:Math.trunc(num(r[5])),assists:positiveInt(r[6]),yellow:positiveInt(r[7]),red:positiveInt(r[8]),matchRole:str(r[9]),goalsFor:r[10]!==''&&r[10]!=null?positiveInt(r[10]):null,goalsConceded:r[11]!==''&&r[11]!=null?positiveInt(r[11]):null,_row:i+2})).filter(x=>x.id);
    const baseline=(b||[]).map((r,i)=>({seasonId:str(r[0]),playerId:str(r[1]),called:positiveInt(r[2]),played:positiveInt(r[3]),goals:Math.trunc(num(r[4])),assists:positiveInt(r[5]),yellow:positiveInt(r[6]),red:positiveInt(r[7]),goalsFor:r[8]!==''&&r[8]!=null?positiveInt(r[8]):null,goalsConceded:r[9]!==''&&r[9]!=null?positiveInt(r[9]):null,_row:i+2})).filter(x=>x.playerId);
    const memberships=(t||[]).map((r,i)=>({seasonId:str(r[0]),playerId:str(r[1]),inRoster:one(r[2]),number:r.length>3?num(r[3]):null,role:r.length>4?str(r[4]):null,status:r.length>5?(str(r[5])||'ATTIVO'):null,keeperNumber:r[6]!==''&&r[6]!=null?positiveInt(r[6]):null,_row:i+2})).filter(x=>x.playerId);
    const roles=(rr||[]).map((r,i)=>({id:str(r[0]),name:str(r[1]),type:str(r[2])==='PORTIERE'?'PORTIERE':'MOVIMENTO',active:one(r[3]),color:safeColor(str(r[4])||rolePalette[i%rolePalette.length]),_row:i+2})).filter(x=>x.id);
    const states=(ss||[]).map((r,i)=>({id:str(r[0]),name:str(r[1]),color:safeColor(str(r[2])),active:one(r[3]),callable:(r[4]===undefined||r[4]===''||r[4]===null)?defaultCallable(str(r[1])):one(r[4]),_row:i+2})).filter(x=>x.id);
    const leagueStandings=(cc||[]).map((r,i)=>({seasonId:str(r[0]),batch:str(r[1]),team:str(r[2]),pg:positiveInt(r[3]),win:positiveInt(r[4]),draw:positiveInt(r[5]),loss:positiveInt(r[6]),gf:positiveInt(r[7]),ga:positiveInt(r[8]),pts:num(r[9]),_row:i+2})).filter(x=>x.seasonId&&x.team&&x.batch);
    const leagueFixtures=(cp||[]).map((r,i)=>({seasonId:str(r[0]),batch:str(r[1]),round:str(r[2]),date:padDate(r[3]),home:str(r[4]),away:str(r[5]),hg:r[6]===''||r[6]==null?null:positiveInt(r[6]),ag:r[7]===''||r[7]==null?null:positiveInt(r[7]),_row:i+2})).filter(x=>x.seasonId&&x.home&&x.away&&x.batch);
    const leagueWidgets=(cw||[]).map((r,i)=>({seasonId:str(r[0]),type:str(r[1]),url:str(r[2]),updatedAt:str(r[3]),_row:i+2})).filter(x=>x.seasonId&&LEAGUE_WIDGET_TYPES.includes(x.type));
    const formations=(ff||[]).map((r,i)=>{let slots={};try{const obj=JSON.parse(str(r[2])||'{}');if(obj && !Array.isArray(obj) && typeof obj==='object')slots=Object.fromEntries(Object.entries(obj).filter(([key,val])=>/^(?:GK|A1|D[1-3]|M[1-3]|B[1-5])$/.test(key)&&typeof val==='string'));if(Array.isArray(obj._convocati))slots._convocati=[...new Set(obj._convocati.filter(id=>typeof id==='string'))];}catch(_){/* record incompleto */}return {seasonId:str(r[0]),module:str(r[1]),slots,updatedAt:str(r[3]),_row:i+2};}).filter(x=>x.seasonId);
    const matchFormations=(fm||[]).map((r,i)=>{let slots={};try{const obj=JSON.parse(str(r[3])||'{}');if(obj&&typeof obj==='object'&&!Array.isArray(obj))slots=Object.fromEntries(Object.entries(obj).filter(([k,v])=>/^(?:GK|A1|D[1-3]|M[1-3]|B[1-5])$/.test(k)&&typeof v==='string'));if(Array.isArray(obj._convocati))slots._convocati=[...new Set(obj._convocati.filter(id=>typeof id==='string'))];}catch(_){}return {matchId:str(r[0]),seasonId:str(r[1]),module:str(r[2]),slots,updatedAt:str(r[4]),_row:i+2};}).filter(x=>x.matchId);
    // Formazioni v1.38: record separati con ID e nome, inclusi i legacy migrati.
    const formationsArchive=decodeFormationArchive(fa);
    const goalEvents=(eg||[]).map((r,i)=>({id:str(r[0]),matchId:str(r[1]),ordinal:positiveInt(r[2]),scorerId:str(r[3]),assistId:str(r[4]),type:str(r[5])||'GOL',_row:i+2})).filter(x=>x.id&&x.matchId).sort((a,b)=>a.ordinal-b.ordinal);
    const eligibility=(ee||[]).map((r,i)=>({seasonId:str(r[0]),playerId:str(r[1]),status:str(r[2]),updatedAt:str(r[3]),_row:i+2})).filter(r=>r.seasonId&&r.playerId);
    return {players,seasons,matches,lineups,goalEvents,eligibility,baseline,memberships,leagueStandings,leagueFixtures,leagueWidgets,formations,matchFormations,formationsArchive,roles:roles.length?roles:structuredClone(legacyRoles),states:states.length?states:structuredClone(legacyStates)};
  }
  async function refreshData() {
    if(!CFG.spreadsheetId) {state.source='demo';render();return;}
    $('#refresh-btn').disabled=true;
    try {
      const token=state.token;
      const data=editor()?await loadPrivate():await loadPublic();
      if(token)state.publicWarnings=[];
      if(token!==state.token)return;
      const firstSynced=state.source!=='drive';
      state.data=data;state.source='drive';state.lastError='';state.lastSync=new Date().toISOString();
      if(canManageFormation())await loadFormationPrivate();else {state.formationReady=false;state.formationError='';}
      if(canManageFormation() && CFG.athletesSpreadsheetId){
        try{await loadAthletePrivate();}catch(error){state.athleteRecords=[];state.athleteReady=false;state.athleteError=safeError(error);}
      }else{state.athleteRecords=[];state.athleteReady=false;state.athleteError='';}
      if(!data.seasons.some(s=>s.id===state.seasonId))state.seasonId=(data.seasons.find(s=>/2026\s*\/\s*(?:27|2027)/i.test(s.name))||data.seasons[0]).id;
      render();if(firstSynced)analyticsTrackPage();
    } catch (error) {
      state.lastError=safeError(error);
      // Se erano disponibili dati precedenti da Drive, mantienili senza sostituirli con la demo.
      toast('Errore sincronizzazione: '+state.lastError,true);render();
    } finally{$('#refresh-btn').disabled=false;}
  }
  function clearPrivateSession(){
    forgetSessionToken();clearTimeout(googleExpiryTimer);googleExpiryTimer=null;
    state.token='';state.tokenExpiresAt=0;state.accountEmail='';state.sheetIds={};state.schemaReady=false;
    state.formationReady=false;state.formationError='';state.formationCleanupWarning='';state.data.formationsArchive=[];state.data.formations=[];state.data.matchFormations=[];
    state.athleteRecords=[];state.athleteReady=false;state.athleteError='';state.analyticsRows=null;state.analyticsError='';state.formationDraft=null;state.formationRecordId='';state.formationNew=false;
    state.finance=null;state.financeRaw=null;state.financeReady=false;state.financeError='';closeModal();
  }
  // Solo token a breve durata nella sessione della scheda. Nessuna password,
  // refresh token o token persistente in localStorage. Il flag locale non autorizza nulla.
  const GOOGLE_SESSION_KEY='expats.fc.google.session.v1';
  const GOOGLE_REMEMBER_KEY='expats.fc.google.remember.v1';
  let googleExpiryTimer=null;
  function rememberedGoogle(){try{return localStorage.getItem(GOOGLE_REMEMBER_KEY)==='1';}catch(_){return false;}}
  function setGoogleRemembered(value){try{if(value)localStorage.setItem(GOOGLE_REMEMBER_KEY,'1');else localStorage.removeItem(GOOGLE_REMEMBER_KEY);}catch(_){}}
  function forgetSessionToken(){try{sessionStorage.removeItem(GOOGLE_SESSION_KEY);}catch(_){}}
  function validGoogleSession(value,now=Date.now()){
    return !!value&&typeof value.token==='string'&&value.token.length>0&&value.clientId===CFG.googleClientId&&value.spreadsheetId===CFG.spreadsheetId&&Number.isFinite(value.expiresAt)&&value.expiresAt>now+5000&&value.expiresAt<=now+3600000;
  }
  function storedGoogleSession(){
    try{const value=JSON.parse(sessionStorage.getItem(GOOGLE_SESSION_KEY)||'null');if(validGoogleSession(value))return value;}catch(_){}
    forgetSessionToken();return null;
  }
  function saveGoogleSession(){
    const value={token:state.token,expiresAt:state.tokenExpiresAt,clientId:CFG.googleClientId,spreadsheetId:CFG.spreadsheetId};
    if(validGoogleSession(value))try{sessionStorage.setItem(GOOGLE_SESSION_KEY,JSON.stringify(value));}catch(_){}
  }
  function scheduleGoogleExpiry(){
    clearTimeout(googleExpiryTimer);
    const token=state.token;
    googleExpiryTimer=setTimeout(()=>{if(state.token!==token)return;clearPrivateSession();render();toast('Sessione Google scaduta. Premi Riconnetti Google.');},Math.max(0,state.tokenExpiresAt-Date.now()));
  }
  async function establishGoogleSession(value){
    if(!validGoogleSession(value))throw new Error('Sessione Google scaduta.');
    state.token=value.token;state.tokenExpiresAt=value.expiresAt;state.accountEmail='';
    const email=await verifyGoogleIdentity();
    if(email!==adminEmail()||!email)throw new Error('Accesso amministrativo riservato all’account configurato.');
    const meta=await googleAPI('?fields=sheets(properties(sheetId,title))');
    if(state.token!==value.token||state.tokenExpiresAt<=Date.now())throw new Error('Sessione Google non più valida.');
    state.sheetIds=Object.fromEntries((meta.sheets||[]).map(s=>[s.properties.title,s.properties.sheetId]));
    if(PUBLIC_SHEETS.some(n=>state.sheetIds[n]===undefined))throw new Error('Database Google Sheets non inizializzato: mancano alcune schede.');
    state.accountEmail=email;
    saveGoogleSession();setGoogleRemembered(true);scheduleGoogleExpiry();
  }
  async function restoreGoogleSession(){
    const value=storedGoogleSession();
    if(!value){await refreshData();return;}
    state.authPending=true;render();
    try{await establishGoogleSession(value);}
    catch(_){clearPrivateSession();}
    finally{state.authPending=false;await refreshData();render();}
  }
  async function auth() {
    if(state.authPending)return;
    if(editor()) {
      const token=state.token;clearPrivateSession();setGoogleRemembered(false);
      render();
      try{window.google?.accounts.oauth2.revoke(token,()=>{});}catch(_){}
      await refreshData();toast('Sessione Google disconnessa.');return;
    }
    if(!CFG.googleClientId||!CFG.spreadsheetId){toast('Configura spreadsheetId e googleClientId nel file config.js.',true);return;}
    if(!window.google?.accounts?.oauth2){toast('Il servizio di accesso Google non è disponibile: verifica la connessione o il blocco popup.',true);return;}
    state.authPending=true;render();
    const reconnect=rememberedGoogle();
    const fail=message=>{state.authPending=false;render();toast(message,true);};
    try{
      const client=google.accounts.oauth2.initTokenClient({client_id:CFG.googleClientId,scope:'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email',error_callback:()=>fail('Accesso interrotto o popup bloccato. Riprova.'),callback:async(response)=>{
        if(response.error||!response.access_token){fail('Accesso Google non riuscito.');return;}
        try{
          const seconds=Math.min(3600,Number(response.expires_in));
          if(!Number.isFinite(seconds)||seconds<=10)throw new Error('Durata della sessione Google non valida.');
          await establishGoogleSession({token:response.access_token,expiresAt:Date.now()+seconds*1000-5000,clientId:CFG.googleClientId,spreadsheetId:CFG.spreadsheetId});
          await refreshData();toast('Google connesso. La sessione resta attiva fino alla scadenza.');
        }catch(error){clearPrivateSession();toast(safeError(error),true);}
        finally{state.authPending=false;render();}
      }});
      client.requestAccessToken(reconnect?{prompt:'',login_hint:adminEmail()}:{prompt:'select_account'});
    }catch(error){fail(safeError(error));}
  }
  const cell = value=>({userEnteredValue:typeof value==='number'?{numberValue:value}:{stringValue:String(value??'')}});
  const rowCells=values=>({values:values.map(cell)});
  async function appendAtomic(operations) {
    const requests=operations.map(({sheet,rows})=>{
      if(state.sheetIds[sheet]===undefined)throw new Error(`Scheda ${sheet} non trovata.`);
      return {appendCells:{sheetId:state.sheetIds[sheet],rows:rows.map(rowCells),fields:'userEnteredValue'}};
    });
    return googleAPI(':batchUpdate',{method:'POST',body:JSON.stringify({requests})});
  }
  async function writeAtomic(ops) {
    if(!state.schemaReady)throw new Error('Aggiorna lo schema Google Sheets alla v1.41 eseguendo aggiornaDatabaseV141.');
    const requests=ops.filter(op=>op.rows?.length).map(op=>{
      const sheetId=state.sheetIds[op.sheet];
      if(sheetId===undefined)throw new Error('Scheda '+op.sheet+' mancante. Esegui aggiornaDatabaseV130 in Apps Script.');
      if(op.row) return {updateCells:{start:{sheetId,rowIndex:op.row-1,columnIndex:0},rows:op.rows.map(rowCells),fields:'userEnteredValue'}};
      return {appendCells:{sheetId,rows:op.rows.map(rowCells),fields:'userEnteredValue'}};
    });
    if(!requests.length)return;
    return googleAPI(':batchUpdate',{method:'POST',body:JSON.stringify({requests})});
  }
  async function requireStatsFlagSchema() {
    const result=await googleAPI(`/values/${encodeURIComponent("'Partite'!L1")}`);
    if(String(result.values?.[0]?.[0]||'').trim()!=='NonAggiornareStatistiche')
      throw new Error('Devi eseguire aggiornaDatabaseV123 in Apps Script prima di salvare partite con il nuovo flag.');
  }
  function baselineRow(b,values) {
    const gf=positiveInt(values.goalsFor),gs=positiveInt(values.goalsConceded);
    return [b.seasonId,b.playerId,positiveInt(values.called),positiveInt(values.played),gf-gs,
      positiveInt(values.assists),positiveInt(values.yellow),positiveInt(values.red),gf,gs];
  }
  async function withBusy(fn) {
    if(state.busy || state.inlineSaving)return;
    state.busy=true;
    document.querySelectorAll('.inline-select,.role-editor-button').forEach(s=>{s.disabled=true;});
    document.querySelectorAll('#modal-root button[data-action^="save-"]').forEach(b=>{b.disabled=true;b.textContent='Salvataggio…';});
    try{await fn();closeModal();await refreshData();toast('Dati salvati su Google Drive.');return true;}
    catch(err){toast('Salvataggio non riuscito: '+safeError(err),true);document.querySelectorAll('#modal-root button[data-action^="save-"]').forEach(b=>{b.disabled=false;b.textContent='Riprova salvataggio';});return false;}
    finally{
      state.busy=false;
      // refreshData() ridisegna la rosa durante il salvataggio: riattivare i menu
      // esistenti nel DOM, non soltanto i vecchi nodi che sono stati sostituiti.
      document.querySelectorAll('.inline-select,.role-editor-button').forEach(s=>{s.disabled=false;});
    }
  }
  function playerRolesModal(playerId){
    if(!editor()||state.busy||state.inlineSaving)return;
    const base=state.data.players.find(p=>p.id===playerId);if(!base)return;
    const p=seasonPlayer(base,state.seasonId),selected=rolesOf(p.role);
    const choices=[...availableRoles(),...selected.filter(n=>!availableRoles().some(r=>r.name===n)).map(name=>({name,color:roleColor(name),inactive:true}))];
    const body=`<p class="modal-explainer">Seleziona uno o più ruoli per <strong>${esc(name(p))}</strong> nella stagione <strong>${esc(activeSeason().name)}</strong>. Ogni ruolo apparirà come badge colorato nella Rosa. Nessuna modifica alle altre stagioni.</p><div class="role-modal-list" role="group" aria-label="Ruoli del giocatore">${choices.map(r=>`<label class="role-modal-choice"><input type="checkbox" data-player-role="1" value="${esc(r.name)}" ${selected.includes(r.name)?'checked':''}>${roleBadge(r.name)}${r.inactive?'<small>Ruolo non più attivo</small>':''}</label>`).join('')}</div><p class="form-guide">I ruoli della rosa sono stagionali. Il ruolo effettivo e i gol fatti/subiti sono registrati separatamente in ogni partita.</p>`;
    modal('Ruoli · '+name(p),body,`<button class="btn btn-secondary" data-action="close-modal">Annulla</button><button class="btn btn-primary" data-action="save-player-roles" data-id="${esc(p.id)}">Salva ruoli</button>`);
  }
  async function savePlayerRoles(playerId){
    if(!editor()||state.busy||state.inlineSaving)return;
    const p=seasonPlayer(state.data.players.find(p=>p.id===playerId),state.seasonId);if(!p)return;
    const next=rolesValue([...document.querySelectorAll('#modal-root [data-player-role]:checked')].map(c=>c.value));
    if(rolesOf(next).some(n=>!availableRoles().some(r=>r.name===n)&&!includesRole(p.role,n))){toast('Ruolo non valido.',true);return;}
    if(rolesValue(p.role)===next){closeModal();return;}
    const old=registration(p.id,state.seasonId);
    await withBusy(()=>writeAtomic([{sheet:'Tesseramenti',...(old?{row:old._row}:{}),rows:[registrationValues(state.seasonId,p.id,isMember(p.id,state.seasonId),p.number,next,p.status,p.keeperNumber)]}]));
  }
  async function saveInline(select) {
    if(!editor()||state.busy||state.inlineSaving)return;
    const base=state.data.players.find(x=>x.id===select.dataset.id);if(!base)return;
    const p=seasonPlayer(base,state.seasonId);
    const col=select.dataset.inline==='status'?'status':'role';
    const next=select.value;
    if(col==='status'&&!availableStates().some(r=>r.id===next)) {toast('Seleziona uno stato valido.',true);return;}
    if(col==='role'&&next&&!availableRoles().some(r=>r.name===next)){toast('Seleziona un ruolo valido.',true);return;}
    if(p[col]===next)return;
    const previous=p[col];
    state.inlineSaving=true;
    document.querySelectorAll('.inline-select,.role-editor-button').forEach(s=>{s.disabled=true;});
    const old=registration(p.id,state.seasonId);
    const row=registrationValues(state.seasonId,p.id,isMember(p.id,state.seasonId),p.number,col==='role'?next:p.role,col==='status'?next:p.status,p.keeperNumber);
    try {
      await writeAtomic([{sheet:'Tesseramenti',...(old?{row:old._row}:{}),rows:[row]}]);
      await refreshData();toast('Valore aggiornato soltanto per '+activeSeason().name+'.');
    }catch(e){select.value=previous;toast('Modifica non salvata: '+safeError(e),true);}
    finally{
      state.inlineSaving=false;
      // La risposta da Google ricrea i select: sblocchiamo quelli correnti.
      document.querySelectorAll('.inline-select,.role-editor-button').forEach(s=>{s.disabled=false;});
    }
  }
  function catalogModal(kind) {
    if(!editor())return;
    const roles=kind==='roles';const items=(roles?state.data.roles:state.data.states).filter(x=>x.active);
    const body=`<p class="modal-explainer">${roles?'Aggiungi, rinomina o disattiva i ruoli e scegli il loro colore. Il tipo PORTIERE determina i gol negativi.':'Aggiungi, rinomina o disattiva gli stati e scegli liberamente il colore.'} Non è possibile eliminare una voce assegnata a un giocatore.</p><div class="catalog-list">${items.map(x=>`<div class="catalog-entry"><div>${roles?`${roleBadge(x.name)}<small>${x.type==='PORTIERE'?'Portiere':'Giocatore di movimento'} · ${esc(x.color||'#488fcf')}</small>`:`${statusBadge(x.id)} <small>${esc(x.color)} · ${x.callable??defaultCallable(x.name)?'Convocabile':'Non convocabile'}</small>`}</div><div><button class="btn btn-secondary btn-small" data-action="catalog-edit" data-kind="${kind}" data-id="${esc(x.id)}">Modifica</button><button class="btn btn-danger btn-small" data-action="catalog-delete" data-kind="${kind}" data-id="${esc(x.id)}">Rimuovi</button></div></div>`).join('')}</div>`;
    modal(roles?'Gestione ruoli e colori':'Gestione stati e colori',body,`<button class="btn btn-secondary" data-action="close-modal">Chiudi</button><button class="btn btn-primary" data-action="catalog-edit" data-kind="${kind}">＋ Aggiungi</button>`);
  }
  function catalogItemForm(kind,id='') {
    if(!editor())return;
    const roles=kind==='roles';const item=(roles?state.data.roles:state.data.states).find(x=>x.id===id);
    const body=`<form id="catalog-form"><div class="field-grid"><div class="field full"><label>Nome ${roles?'ruolo':'stato'} *</label><input class="form-control" name="name" required maxlength="45" value="${esc(item?.name||'')}"></div>${roles?`<div class="field full"><label>Tipo statistico</label><select name="type" class="form-control"><option value="MOVIMENTO" ${item?.type!=='PORTIERE'?'selected':''}>Giocatore di movimento</option><option value="PORTIERE" ${item?.type==='PORTIERE'?'selected':''}>Portiere (gol subiti negativi)</option></select><small>Cambiare il tipo dei ruoli già assegnati può rendere incompatibili i gol storici.</small></div><div class="field full"><label>Colore ruolo</label><input type="color" name="color" class="status-color-input" value="${safeColor(item?.color||'#488fcf')}"></div>`:`<div class="field full"><label>Colore stato</label><input type="color" name="color" class="status-color-input" value="${safeColor(item?.color||'#488fcf')}"></div><div class="field full"><label><input type="checkbox" name="callable" value="1" ${item?(item.callable??defaultCallable(item.name)?'checked':''):''}> Convocabile</label><small>Determina inclusione nel conteggio e in Seleziona tutti.</small></div>`}</div></form>`;
    modal(item?'Modifica '+(roles?'ruolo':'stato'):'Nuovo '+(roles?'ruolo':'stato'),body,`<button class="btn btn-secondary" data-action="${roles?'manage-roles':'manage-states'}">Indietro</button><button class="btn btn-primary" data-action="catalog-save" data-kind="${kind}" data-id="${esc(id)}">Salva</button>`);
  }
  async function saveCatalog(kind,id='') {
    if(!editor())return;
    const f=$('#catalog-form');if(!f?.reportValidity())return;
    const v=Object.fromEntries(new FormData(f).entries());
    const nameNew=v.name.trim();const role=kind==='roles';const rows=role?state.data.roles:state.data.states;
    const old=rows.find(x=>x.id===id);
    if(rows.some(x=>x.active&&x.id!==id&&x.name.toLocaleLowerCase('it')===nameNew.toLocaleLowerCase('it'))){toast('Esiste già una voce con questo nome.',true);return;}
    const affectedReg=old?state.data.memberships.filter(m=>role?includesRole(m.role,old.name):m.status===old.id):[];
    const affectedLegacy=old?state.data.players.filter(p=>role?includesRole(p.role,old.name):p.status===old.id):[];
    if(role&&old&&old.type!==v.type && (state.data.baseline.some(b=>b.goals!==0&&(affectedReg.some(r=>r.playerId===b.playerId&&r.seasonId===b.seasonId)||(!registration(b.playerId,b.seasonId)&&affectedLegacy.some(p=>p.id===b.playerId))))||state.data.lineups.some(l=>l.goals!==0&&state.data.matches.some(m=>m.id===l.matchId&&(affectedReg.some(r=>r.playerId===l.playerId&&r.seasonId===m.seasonId)||(!registration(l.playerId,m.seasonId)&&affectedLegacy.some(p=>p.id===l.playerId))))))){
      toast('Impossibile cambiare il tipo: esistono gol storici riferiti al ruolo in una stagione.',true);return;
    }
    const itemId=old?.id||uid(role?'role':'status');
    if(!role&&old&&['medical','csi','missing','unverified'].some(k=>athleteStatusId(k)===old.id)&&(nameNew!==old.name||v.callable)){toast('Gli stati automatici di idoneità non possono essere rinominati o resi convocabili.',true);return;}
    const op={sheet:role?'Ruoli':'Stati',...(old?{row:old._row}:{}),rows:[role?[itemId,nameNew,v.type,1,safeColor(v.color)]:[itemId,nameNew,safeColor(v.color),1,v.callable?1:0]]};
    const ops=[op];
    if(role&&old&&old.name!==nameNew){
      for(const r of affectedReg)ops.push({sheet:'Tesseramenti',row:r._row,rows:[registrationValues(r.seasonId,r.playerId,r.inRoster,r.number,rolesValue(rolesOf(r.role).map(n=>n===old.name?nameNew:n)),r.status,r.keeperNumber)]});
      for(const p of affectedLegacy)ops.push({sheet:'Giocatori',row:p._row,rows:[[p.id,p.number,p.firstName,p.lastName,p.status,rolesValue(rolesOf(p.role).map(n=>n===old.name?nameNew:n)),p.notes||'']]});
    }
    const ok=await withBusy(()=>writeAtomic(ops));if(ok)catalogModal(kind);
  }
  async function deleteCatalog(kind,id) {
    if(!editor())return;
    const role=kind==='roles';const item=(role?state.data.roles:state.data.states).find(x=>x.id===id);
    if(!item)return;
    if(!role&&['medical','csi','missing','unverified'].some(k=>athleteStatusId(k)===id)){toast('Stato automatico necessario a Dati Atleti.',true);return;}
    if(state.data.memberships.some(m=>role?includesRole(m.role,item.name):m.status===item.id)||state.data.players.some(p=>role?includesRole(p.role,item.name):p.status===item.id)){toast('Voce usata in una o più stagioni: riassegnala prima di rimuoverla.',true);return;}
    if(!confirm(`Rimuovere ${item.name} dall’elenco delle opzioni?`))return;
    const row=role?[item.id,item.name,item.type,0,safeColor(item.color)]:[item.id,item.name,item.color,0,item.callable?1:0];
    const ok=await withBusy(()=>writeAtomic([{sheet:role?'Ruoli':'Stati',row:item._row,rows:[row]}]));if(ok)catalogModal(kind);
  }
  async function setRosterMembership(playerId,add) {
    if(!editor()||state.busy)return;
    const base=state.data.players.find(x=>x.id===playerId),sid=state.seasonId;
    if(!base||!sid)return;
    const existing=registration(playerId,sid);
    // Nessun trasferimento automatico di numero, ruolo o stato dalle altre stagioni.
    const p=existing?seasonPlayer(base,sid):{...base,number:0,keeperNumber:null,role:'',status:'ATTIVO'};
    if(add){
      if(isMember(playerId,sid))return;
      const conflict=state.data.players.find(x=>x.id!==playerId&&p.number!==0&&seasonPlayer(x,sid).number===p.number&&isMember(x.id,sid));
      if(conflict){toast(`La maglia ${p.number} è già usata da ${name(conflict)} in questa stagione.`,true);return;}
    }else{
      if(!isMember(playerId,sid))return;
      if(!confirm(`Rimuovere ${name(base)} dalla rosa ${activeSeason().name}?\n\nLe partite e tutte le statistiche storiche resteranno archiviate.`))return;
    }
    const row=registrationValues(sid,playerId,add,p.number,p.role,p.status,p.keeperNumber);
    const ok=await withBusy(()=>writeAtomic([{sheet:'Tesseramenti',...(existing?{row:existing._row}:{}),rows:[row]}]));
    if(ok){state.rosterScope=add?'season':state.rosterScope;navigate('players');}
  }
  async function savePlayer(playerId) {
    if(!editor())return;
    const form=$('#player-form');if(!form?.reportValidity())return;
    const v=Object.fromEntries(new FormData(form).entries());
    if(!v.firstName.trim()||!v.lastName.trim()){toast('Nome e cognome obbligatori.',true);return;}
    const player=state.data.players.find(p=>p.id===playerId);
    const id=playerId||uid('p');
    const entries=[...form.querySelectorAll('.season-registration')].map(el=>{
      const get=field=>el.querySelector(`[data-season-field="${field}"]`);
      return {seasonId:el.dataset.seasonId,inRoster:get('inRoster').checked,number:positiveInt(get('number').value),role:rolesValue([...el.querySelectorAll('[data-season-field="role"]:checked')].map(x=>x.value)),status:get('status').value,keeperNumber:get('keeperNumber').value===''?null:positiveInt(get('keeperNumber').value)};
    });
    for(const r of entries){
      if(r.number>99||r.keeperNumber!=null&&(r.keeperNumber<1||r.keeperNumber>99)){toast('I numeri di maglia devono essere compresi tra 0 e 99.',true);return;}
      if(rolesOf(r.role).some(name=>!availableRoles().some(x=>x.name===name)&&!includesRole(registration(id,r.seasonId)?.role||player?.role,name))){toast('Uno dei ruoli selezionati non è valido.',true);return;}
      if(!availableStates().some(x=>x.id===r.status)){toast('Stato non valido.',true);return;}
      if(!r.inRoster)continue;
      const proposed=[r.number];
      if(dualKitNeeded(r.role,id,r.seasonId))proposed.push(r.keeperNumber??r.number);
      const duplicate=state.data.players.find(p=>{
        if(p.id===id||!isMember(p.id,r.seasonId))return false;
        const other=seasonPlayer(p,r.seasonId);
        const numbers=[other.number];
        if(dualKitNeeded(other.role,other.id,r.seasonId))numbers.push(keeperKitNumber(other));
        return proposed.some(n=>n>0&&numbers.includes(n));
      });
      if(duplicate){toast(`Numero di maglia già utilizzato da ${name(duplicate)} nella stagione ${state.data.seasons.find(s=>s.id===r.seasonId)?.name}.`,true);return;}
    }
    // La scheda Giocatori conserva solo identità e note; gli attributi legacy non vengono più modificati.
    const vals=[id,player?.number??0,v.firstName.trim(),v.lastName.trim(),player?.status||'ATTIVO',player?.role||'',(v.notes||'').trim()];
    const operations=[{sheet:'Giocatori',...(player?{row:player._row}:{}),rows:[vals]}];
    const appended=[];
    for(const r of entries){
      const old=registration(id,r.seasonId);
      if(old){
        if(old.inRoster!==r.inRoster||old.number!==r.number||old.role!==r.role||old.status!==r.status||(old.keeperNumber??null)!==r.keeperNumber)
          operations.push({sheet:'Tesseramenti',row:old._row,rows:[registrationValues(r.seasonId,id,r.inRoster,r.number,r.role,r.status,r.keeperNumber)]});
      }else if(r.inRoster||(player&&seasonEvidence(id,r.seasonId)))appended.push(registrationValues(r.seasonId,id,r.inRoster,r.number,r.role,r.status,r.keeperNumber));
    }
    if(appended.length)operations.push({sheet:'Tesseramenti',rows:appended});
    await withBusy(()=>writeAtomic(operations));
  }
  async function saveSeason(seasonId='') {
    if(!editor())return;
    const f=$('#season-form');if(!f.reportValidity())return;
    const v=Object.fromEntries(new FormData(f).entries());
    const label=v.name.trim();
    if(state.data.seasons.some(s=>s.id!==seasonId&&s.name.toLocaleLowerCase('it')===label.toLocaleLowerCase('it'))){toast('Esiste già una stagione con questo nome.',true);return;}
    if(v.start&&v.end&&v.end<v.start){toast('La data di fine precede quella di inizio.',true);return;}
    const current=state.data.seasons.find(s=>s.id===seasonId);
    const id=current?.id||uid('s');
    const saved=await withBusy(()=>writeAtomic([{sheet:'Stagioni',...(current?{row:current._row}:{}),rows:[[id,label,v.start,v.end]]}]));
    if(saved){state.seasonId=id;render();}
  }
  async function saveBaseline(playerId) {
    if(!editor())return;
    const f=$('#baseline-form');if(!f.reportValidity())return;
    const v=Object.fromEntries(new FormData(f).entries());
    const sid=state.seasonId;
    const detail=state.data.lineups.filter(l=>l.playerId===playerId&&state.data.matches.some(m=>m.id===l.matchId&&m.seasonId===sid&&!m.noStats));
    const values={};
    for(const key of ['called','played','goalsFor','goalsConceded','assists','yellow','red']) {
      const sum=detail.reduce((t,l)=>t+(key==='goalsFor'?goalParts(l).scored:key==='goalsConceded'?goalParts(l).conceded:lineupStat(l,key,playerId)),0);
      if(!/^\d+$/.test(v[key])||Number(v[key])<sum||Number(v[key])>9999){toast('Totale non valido per '+key+'.',true);return;}
      values[key]=Number(v[key])-sum;
    }
    if(Number(v.played)>Number(v.called)){toast('Le presenze non possono superare le convocazioni.',true);return;}
    const old=state.data.baseline.find(b=>b.playerId===playerId&&b.seasonId===sid);
    const row=baselineRow(old||{seasonId:sid,playerId},values);
    await withBusy(()=>writeAtomic([{sheet:'Pregresso',...(old?{row:old._row}:{}),rows:[row]}]));
  }
  async function importResults() {
    if(!editor())return;
    const checked=checkedImport();
    if(!checked.rows.length){toast('Nessuna nuova partita da importare.',true);return;}
    if(!state.importPreview || JSON.stringify(checked)!==JSON.stringify(state.importPreview)) {previewImport();toast('Controlla l’anteprima aggiornata prima di importare.',true);return;}
    const rows=checked.rows.map(m=>[uid('m'),checked.sid,m.date,m.opponent,m.venue,m.goalsFor,m.goalsAgainst,m.competition,m.notes,0,positiveInt(m.ownGoalsFor),1]);
    const ok=await withBusy(()=>writeAtomic([{sheet:'Partite',rows}]));
    if(ok){state.seasonId=checked.sid;state.importPreview=null;navigate('matches');toast('Importate '+rows.length+' partite su Google Drive.');}
  }
  function collectLineup() {
    const rows=[...document.querySelectorAll('#match-form .roster-entry')];
    const all=rows.map(row=>{
      const get=k=>row.querySelector(`[data-line="${k}"]`);
      const keeper=get('matchRole').value==='PORTIERE';
      const played=get('played').checked;
      const n=played?positiveInt(get('goals').value):0;
      return {playerId:row.dataset.playerId,called:get('called').checked,played,
        matchRole:get('matchRole').value,goalsFor:keeper?0:n,goalsConceded:keeper?n:0,
        goals:keeper?-n:n,assists:positiveInt(get('assists').value),yellow:positiveInt(get('yellow').value),red:positiveInt(get('red').value)};
    });
    if(all.some(l=>(l.played&&!l.called)||(!l.played&&(l.goalsFor||l.goalsConceded||l.assists||l.yellow||l.red))))throw new Error('I giocatori con statistiche devono risultare presenti e convocati.');
    if(all.some(l=>l.yellow>2||l.red>1||l.goalsFor>99||l.goalsConceded>99||l.assists>99))throw new Error('Valori della distinta fuori limite.');
    return all;
  }
  function emptyLineup(l) {return !l.called&&!l.played&&!l.goalsFor&&!l.goalsConceded&&!l.assists&&!l.yellow&&!l.red;}
  async function saveMatch() {
    if(!editor())return;
    const f=$('#match-form');if(!f||!f.reportValidity())return;
    const v=Object.fromEntries(new FormData(f).entries());
    const matchId=f.dataset.editId;
    const existing=state.data.matches.find(m=>m.id===matchId);
    if(positiveInt(v.goalsFor)>99||positiveInt(v.goalsAgainst)>99){toast('Punteggio non valido.',true);return;}
    if(!/^\d{1,2}$/.test(String(v.ownGoalsFor??'')) || positiveInt(v.ownGoalsFor)>positiveInt(v.goalsFor)){
      toast('Gli autogol a favore devono essere un intero fra 0 e i gol segnati dagli Expats.',true);return;
    }
    if(state.data.matches.some(m=>m.id!==matchId && matchIdentity(m.seasonId,m)===matchIdentity(v.seasonId,{date:v.date,opponent:v.opponent,venue:v.venue}))){toast('Questa partita è già registrata nella stagione.',true);return;}
    let lineup;
    try {lineup=collectLineup();}catch(error){toast(safeError(error),true);return;}
    const keeperRows=lineup.filter(l=>l.played&&l.matchRole==='PORTIERE');
    if(!keeperRows.length && lineup.some(l=>l.played) && positiveInt(v.goalsAgainst)>0){toast('Nessun portiere selezionato per questa partita. Imposta il ruolo Portiere nella distinta per chi ha difeso la porta.',true);return;}
    if(keeperRows.length===1){keeperRows[0].goalsConceded=positiveInt(v.goalsAgainst);keeperRows[0].goals=-positiveInt(v.goalsAgainst);}
    if(keeperRows.length>1 && keeperRows.reduce((s,l)=>s+l.goalsConceded,0)!==positiveInt(v.goalsAgainst)){
      const attributed=keeperRows.reduce((s,l)=>s+l.goalsConceded,0);
      toast(`Gol subiti dai portieri: ${attributed} assegnati, ma gli avversari ne hanno segnati ${positiveInt(v.goalsAgainst)}. Correggi la ripartizione prima di salvare.`,true);
      const panel=$('#keeper-allocation');panel?.scrollIntoView({behavior:'smooth',block:'center'});
      return;
    }
    // Nelle partite precedenti, salva gli aggregati invariati finché non si
    // modifica la nuova sezione gol/assist. Non inventa coppie marcatore-assist.
    const previousEvents=(state.data.goalEvents||[]).filter(g=>g.matchId===matchId);
    const eventMode=!existing||previousEvents.length>0||f.dataset.goalEdited==='1';
    let goalEvents=[];
    if(eventMode){
      try{
        lineup.forEach(l=>{l.goalsFor=0;l.assists=0;l.goals=l.goalsConceded?-l.goalsConceded:0;});
        goalEvents=collectGoalEditor(lineup);
      }catch(error){toast(safeError(error),true);return;}
      const previousAssists=state.data.lineups.filter(l=>l.matchId===matchId).reduce((v,l)=>v+positiveInt(l.assists),0);
      const newAssists=goalEvents.filter(x=>x.assistId).length;
      if(existing&&!previousEvents.length&&previousAssists>newAssists&&!window.confirm(`Questa vecchia partita contiene ${previousAssists} assist senza associazione a un gol. Hai collegato ${newAssists} assist. Continuando, sostituirai i vecchi totali della distinta. Confermi?`))return;
    }else if(positiveInt(v.goalsFor)!==positiveInt(existing.goalsFor)){
      toast('Hai modificato il risultato: associa i singoli gol nella sezione Reti e assist prima di salvare.',true);return;
    }
    v.ownGoalsFor=eventMode?goalEvents.filter(e=>e.type==='AUTOGOL').length:positiveInt(existing.ownGoalsFor);
    const totalGoals=lineup.reduce((t,l)=>t+l.goalsFor,0);
    if(totalGoals+positiveInt(v.ownGoalsFor)>positiveInt(v.goalsFor)){toast('Gol individuali + autogol a favore superano i gol segnati dagli Expats. Correggi il risultato o la distinta.',true);return;}
    const id=existing?.id||uid('m');
    const noStats=!!f.querySelector('[name="noStats"]:checked');
    const oldLineups=state.data.lineups.filter(l=>l.matchId===id);
    const oldMap=new Map(oldLineups.map(l=>[l.playerId,l]));
    const newMap=new Map(lineup.map(l=>[l.playerId,l]));
    const operations=[];
    // Regola v1.23: il Pregresso NON viene mai modificato dal salvataggio.
    // La distinta è sempre conservata; il flag sulla Partita determina se conta.
    // Le vecchie righe non si cancellano: vengono azzerate, preservando gli ID.
    for(const old of oldLineups)if(!newMap.has(old.playerId)){
      operations.push({sheet:'Distinte',row:old._row,rows:[[old.id,id,old.playerId,0,0,0,0,0,0,old.matchRole||'',0,0]]});
    }
    const matchRow=[id,v.seasonId,v.date,v.opponent.trim(),v.venue,positiveInt(v.goalsFor),positiveInt(v.goalsAgainst),(v.competition||'').trim(),(v.notes||'').trim(),0,positiveInt(v.ownGoalsFor),noStats?1:0];
    operations.unshift({sheet:'Partite',...(existing?{row:existing._row}:{}),rows:[matchRow]});
    for(const l of lineup) {
      const old=oldMap.get(l.playerId);
      if(!old && emptyLineup(l))continue;
      if(old||!emptyLineup(l))operations.push({sheet:'Distinte',...(old?{row:old._row}:{}),rows:[[old?.id||uid('l'),id,l.playerId,l.called?1:0,l.played?1:0,l.goals,l.assists,l.yellow,l.red,l.matchRole,l.goalsFor,l.goalsConceded]]});
    }
    if(eventMode){
      const known=previousEvents.sort((a,b)=>a.ordinal-b.ordinal);
      goalEvents.forEach((e,i)=>operations.push({sheet:'EventiGol',...(known[i]?{row:known[i]._row}:{}),rows:[[known[i]?.id||uid('gol'),id,i+1,e.scorerId||'',e.assistId||'',e.type]]}));
      for(let i=goalEvents.length;i<known.length;i++)operations.push({sheet:'EventiGol',row:known[i]._row,rows:[['','','','','','']]});
    }
    const saved=await withBusy(async()=>{
      await requireStatsFlagSchema();
      await writeAtomic(operations);
    });
    if(saved){state.seasonId=v.seasonId;navigate('matches');}
  }
  // Tutti i portieri che hanno giocato in questa partita sono selezionabili
  // individualmente. RuoloPartita + GolFatti/GolSubiti sono colonne indipendenti.
  function changeMatchRole(select) {
    const row=select.closest('.roster-entry');if(!row)return;
    const previouslyKeeper=row.dataset.keeper==='1';
    const nowKeeper=select.value==='PORTIERE';
    if(previouslyKeeper===nowKeeper)return;
    const previous=positiveInt(row.querySelector('[data-line="goals"]').value);
    if(previous>0 && !window.confirm(`Il valore gol (${previous}) verrà azzerato perché cambia il ruolo giocato. Confermi?`)){
      select.value=previouslyKeeper?'PORTIERE':'MOVIMENTO';return;
    }
    row.dataset.keeper=nowKeeper?'1':'0';
    const goal=row.querySelector('[data-line="goals"]');goal.value='0';goal.readOnly=false;
    const label=row.querySelector('.player-label');
    const jerseyIcon=label?.querySelector('.shirt-wrap');
    if(jerseyIcon){
      jerseyIcon.classList.toggle('shirt-keeper',nowKeeper);
      jerseyIcon.classList.toggle('shirt-outfield',!nowKeeper);
      const path=jerseyIcon.querySelector('path');if(path)path.setAttribute('fill',nowKeeper?'#ff9e38':'#61baf7');
      const number=jerseyIcon.querySelector('.shirt-number');if(number){number.style.color=nowKeeper?'#0b1c2a':'#ffffff';const player=seasonPlayer(state.data.players.find(p=>p.id===row.dataset.playerId),document.querySelector('#match-form [name="seasonId"]')?.value||state.seasonId);if(player)number.textContent=kitForMatch(player,nowKeeper,document.querySelector('#match-form [name="seasonId"]')?.value||state.seasonId);}
    }
    goal.setAttribute('aria-label',`${nowKeeper?'Gol subiti':'Gol segnati'} ${label?.textContent.trim()||''}`);
    syncKeeperGoals();updateLineupSummary();
  }
  function keeperParticipants(form) {
    return [...form.querySelectorAll('.roster-entry[data-keeper="1"]')]
      .filter(row=>row.querySelector('[data-line="played"]').checked);
  }
  function keeperAllocationSummary() {
    const form=$('#match-form');const panel=$('#keeper-allocation');
    if(!form||!panel)return;
    const playing=keeperParticipants(form);
    const goals=positiveInt(form.querySelector('[name="goalsAgainst"]')?.value);
    const assigned=playing.reduce((sum,row)=>sum+positiveInt(row.querySelector('[data-line="goals"]').value),0);
    const result=panel.querySelector('#keeper-allocation-result');
    if(!result)return;
    if(playing.length===1){
      result.textContent=`${goals} gol subiti attribuiti automaticamente all'unico portiere presente.`;
      result.classList.remove('allocation-error');
    } else {
      const difference=goals-assigned;
      result.textContent=difference===0
        ? `Ripartizione corretta: ${assigned} su ${goals} gol subiti.`
        : difference>0
          ? `Assegnati ${assigned} su ${goals}: mancano ${difference} gol da attribuire.`
          : `Assegnati ${assigned} su ${goals}: ${-difference} gol di troppo.`;
      result.classList.toggle('allocation-error',difference!==0);
    }
  }
  function renderKeeperAllocation() {
    const form=$('#match-form');const panel=$('#keeper-allocation');
    if(!form||!panel)return;
    const playing=keeperParticipants(form);
    if(!playing.length){
      panel.innerHTML='<div class="keeper-allocation-help">🧤 Nessun portiere risulta presente. Se ne ha giocato uno, spunta la sua casella Pres.</div>';
      return;
    }
    const rows=playing.map(row=>{
      const player=state.data.players.find(p=>p.id===row.dataset.playerId);
      const n=positiveInt(row.querySelector('[data-line="goals"]').value);
      return {id:row.dataset.playerId,name:player?name(player):'Portiere',number:(()=>{const p=seasonPlayer(player,form.querySelector('[name="seasonId"]').value);return p?kitForMatch(p,true,form.querySelector('[name="seasonId"]').value):'';})(),n};
    });
    const multiple=rows.length>1;
    panel.innerHTML=`<div class="keeper-allocation-title">🧤 Ripartizione gol subiti · ${rows.length} ${rows.length===1?'portiere':'portieri'} in campo</div>
      <p class="keeper-allocation-explainer">${multiple?'Indica quanti gol ha subito ciascun portiere, anche se sono entrambi scesi in campo. Il totale deve essere uguale ai gol degli avversari.':'I gol subiti vengono assegnati automaticamente al portiere che ha giocato.'} Nella rosa saranno mostrati con segno negativo.</p>
      ${multiple?`<div class="keeper-allocation-grid">${rows.map(p=>`<label class="keeper-allocation-player"><span class="keeper-allocation-name">${esc(p.name)} <small>n° ${esc(p.number)}</small></span><span class="keeper-allocation-field">Gol subiti <input type="number" data-keeper-allocation="${esc(p.id)}" min="0" max="99" step="1" value="${p.n}" inputmode="numeric" aria-label="Gol subiti da ${esc(p.name)}"></span></label>`).join('')}</div>`:''}
      <div id="keeper-allocation-result" class="keeper-allocation-result" role="status"></div>`;
    keeperAllocationSummary();
  }
  function syncKeeperGoals() {
    const form=$('#match-form');if(!form)return;
    const keepers=[...form.querySelectorAll('.roster-entry[data-keeper="1"]')];
    const playing=keeperParticipants(form);
    const goals=positiveInt(form.querySelector('[name="goalsAgainst"]')?.value);
    for(const row of keepers){
      const input=row.querySelector('[data-line="goals"]');
      if(!row.querySelector('[data-line="played"]').checked){input.value='0';input.readOnly=true;}
      else if(playing.length===1){input.value=String(goals);input.readOnly=true;}
      else {input.readOnly=false;}
      input.title=playing.length===1?'Gol subiti assegnati automaticamente dal risultato':'Gol subiti dal portiere (ripartizione manuale)';
    }
    renderKeeperAllocation();
  }
  function updateLineupSummary() {
    const wrap=$('#match-form');if(!wrap)return;
    const rows=[...wrap.querySelectorAll('.roster-entry')];
    let called=0,played=0;
    for(const row of rows){
      const selected=row.querySelector('[data-line="called"]').checked;
      const onField=row.querySelector('[data-line="played"]').checked;
      if(selected)called++;if(onField)played++;
      row.classList.toggle('is-called',selected);
      row.classList.toggle('is-played',onField);
    }
    const text=$('#lineup-summary');if(text)text.textContent=`${called} convocati · ${played} presenze`;
  }
  function rosterToggle(target) {
    const row=target.closest('.roster-entry');if(!row)return;
    const get=k=>row.querySelector(`[data-line="${k}"]`);
    if(target.dataset.line==='played'&&target.checked)get('called').checked=true;
    if(target.dataset.line==='called'&&!target.checked)get('played').checked=false;
    const played=get('played').checked;
    for(const k of ['goals','assists','yellow','red']){get(k).disabled=!played;if(!played)get(k).value='0';}
    syncKeeperGoals();
    updateLineupSummary();
  }
  function bulkCalled(checked) {
    document.querySelectorAll('#match-form .roster-entry').forEach(row=>{
      const called=row.querySelector('[data-line="called"]');called.checked=checked;rosterToggle(called);
    });
    updateLineupSummary();
  }
  function handleClick(event) {
    if(event.target.classList.contains('modal-backdrop')){closeModal();return;}
    const btn=event.target.closest('button,[data-player],[data-match],[data-season]'); if(!btn)return;
    if(btn.dataset.nav){navigate(btn.dataset.nav);return;}
    if(event.target.closest('select,input,textarea,a'))return;
    if(btn.dataset.player){profile(btn.dataset.player);return;}
    if(btn.dataset.match){matchDetail(btn.dataset.match);return;}
    if(btn.dataset.season){state.seasonId=btn.dataset.season;navigate('dashboard');return;}
    const action=btn.dataset.action;
    if(action==='close-modal')closeModal();
    else if(action==='analytics-privacy')analyticsPrivacyDialog();
    else if(action==='formation-refresh'){loadFormationPrivate().then(render);}
    else if(action==='finance-tab'){state.financeTab=btn.dataset.tab||'movimenti';render();}
    else if(action==='finance-sort'){
      const detail=btn.dataset.scope==='detail',columns=detail?financeDetailColumns:financeBalanceColumns,sort=detail?state.financeDetailSort:state.financeSort,key=btn.dataset.key;
      if(!columns.some(c=>c[0]===key))return;
      const open=btn.closest('details')?.open;
      const scroll=btn.closest('.table-shell')?.scrollLeft||0;
      sort.dir=sort.key===key?-sort.dir:1;sort.key=key;render();
      if(detail&&open){const d=document.querySelector('details:has(.finance-sort-button[data-scope="detail"])');if(d)d.open=true;}
      const next=document.querySelector('.finance-sort-button[data-scope="'+(detail?'detail':'balance')+'"][data-key="'+key+'"]');
      if(next){const shell=next.closest('.table-shell');if(shell)shell.scrollLeft=scroll;next.focus({preventScroll:true});}
    }
    else if(action==='finance-refresh')loadFinancePrivate();
    else if(action==='finance-sync-fixed')syncFixedFees();
    else if(action==='finance-export')financeExport();
    else if(action==='finance-movement')financeMovementForm(btn.dataset.id||'');
    else if(action==='finance-fee')financeFeeForm(btn.dataset.id||'');
    else if(action==='finance-fee-bulk')financeBulkFeeForm();
    else if(action==='finance-save-fee-bulk')financeSaveBulkFees();
    else if(action==='finance-category')financeCategoryForm(btn.dataset.id||'');
    else if(action==='finance-save-movement')financeSave('movement',btn.dataset.id||'');
    else if(action==='finance-save-fee')financeSave('fee',btn.dataset.id||'');
    else if(action==='finance-save-category')financeSave('category',btn.dataset.id||'');
    else if(action==='finance-pay-movement')financePaymentForm('movement',btn.dataset.id);
    else if(action==='finance-pay-fee')financePaymentForm('fee',btn.dataset.id);
    else if(action==='finance-save-payment')financeSavePayment(btn.dataset.kind,btn.dataset.id);
    else if(action==='finance-remove')financeRemove(btn.dataset.kind,btn.dataset.id);
    else if(action==='finance-history')financePaymentHistory(btn.dataset.kind,btn.dataset.id);
    else if(action==='finance-cancel-payment')financeCancelPayment(btn.dataset.kind,btn.dataset.id);
    else if(action==='analytics-refresh')loadAnalytics();
    else if(action==='analytics-export')analyticsExportCSV();
    else if(action==='analytics-days'){state.analyticsDays=Number(btn.dataset.days)||30;render();}
    else if(action==='formation-print-a4')printFormationA4();
    else if(action==='rotation-add')rotationEditor();
    else if(action==='rotation-edit')rotationEditor(Number(btn.dataset.index));
    else if(action==='rotation-save-change')rotationSaveChange(Number(btn.dataset.index));
    else if(action==='rotation-remove')rotationCommand('remove',Number(btn.dataset.index));
    else if(action==='rotation-auto')rotationCommand('auto');
    else if(action==='rotation-clear')rotationCommand('clear');
    else if(action==='formation-new')newFormation();
    else if(action==='formation-confirm-called')confirmFormationCalled();
    else if(action==='formation-edit-called'){ensureFormationDraft().confirmed=false;render();}
    else if(action==='formation-called-all')formationCalledAll(true);
    else if(action==='formation-called-clear')formationCalledAll(false);
    else if(action==='formation-pick')openFormationPicker(btn.dataset.slot);
    else if(action==='formation-assign'){changeFormationPlayer(btn.dataset.slot,btn.dataset.id);closeModal();}
    else if(action==='formation-remove'){changeFormationPlayer(btn.dataset.slot,'');closeModal();}
    else if(action==='save-athlete')saveAthlete(btn.dataset.id).catch(e=>toast(safeError(e),true));
    else if(action==='save-formation')saveFormation().catch(e=>toast(safeError(e),true));
    else if(action==='reset-formation')resetFormation();
    else if(action==='match-formation'){const match=state.data.matches.find(m=>m.id===btn.dataset.id);if(match&&canManageFormation()){closeModal();state.seasonId=match.seasonId;state.formationMatchId=match.id;state.formationRecordId='';state.formationNew=false;state.formationDraft=null;navigate('formation');}}
    else if(action==='league-widgets')leagueWidgetsDialog();
    else if(action==='league-widgets-save')leagueWidgetsSave().catch(e=>toast(safeError(e),true));
    else if(action==='league-tab'){state.leagueTab=btn.dataset.tab==='calendario'?'calendario':'classifica';render();analyticsTrackPage();}
    else if(action==='league-import')leagueImportDialog(btn.dataset.kind);
    else if(action==='league-validate')leagueValidate(btn.dataset.kind);
    else if(action==='league-save')leagueSave(btn.dataset.kind);
    else if(action==='league-download')leagueDownload(btn.dataset.kind);
    else if(action==='manage-roles')catalogModal('roles');
    else if(action==='edit-player-roles')playerRolesModal(btn.dataset.id);
    else if(action==='save-player-roles')savePlayerRoles(btn.dataset.id).catch(e=>toast(safeError(e),true));
    else if(action==='manage-states')catalogModal('states');
    else if(action==='catalog-edit')catalogItemForm(btn.dataset.kind,btn.dataset.id);
    else if(action==='catalog-save')saveCatalog(btn.dataset.kind,btn.dataset.id).catch(e=>toast(safeError(e),true));
    else if(action==='catalog-delete')deleteCatalog(btn.dataset.kind,btn.dataset.id).catch(e=>toast(safeError(e),true));
    else if(action==='new-player')playerForm();
    else if(action==='edit-player')playerForm(btn.dataset.id);
    else if(action==='remove-from-roster')setRosterMembership(btn.dataset.id,false).catch(e=>toast(safeError(e),true));
    else if(action==='restore-to-roster')setRosterMembership(btn.dataset.id,true).catch(e=>toast(safeError(e),true));
    else if(action==='new-season')seasonForm();
    else if(action==='edit-season')seasonForm(btn.dataset.id);
    else if(action==='edit-match')editMatchForm(btn.dataset.id);
    else if(action==='delete-match')deleteMatchConfirm(btn.dataset.id);
    else if(action==='confirm-delete-match')deleteMatch(btn.dataset.id).catch(e=>toast(safeError(e),true));
    else if(action==='edit-baseline')baselineForm(btn.dataset.id);
    else if(action==='save-baseline')saveBaseline(btn.dataset.id);
    else if(action==='import-results')importResultsForm();
    else if(action==='preview-import')previewImport();
    else if(action==='execute-import')importResults().catch(e=>toast(safeError(e),true));
    else if(action==='download-template')downloadTemplate();
    else if(action==='new-match')matchForm();
    else if(action==='save-player')savePlayer(btn.dataset.id);
    else if(action==='save-season')saveSeason(btn.dataset.id);
    else if(action==='save-match')saveMatch();
    else if(action==='mark-all-called')bulkCalled(true);
    else if(action==='clear-all-called')bulkCalled(false);
    else if(action==='export')exportCSV();
  }
  document.addEventListener('click',handleClick);
  document.addEventListener('keydown',event=>{if(event.key==='Escape')closeModal();});
  document.addEventListener('change',event=>{
    if(event.target.matches('#player-form [data-season-field="role"]')){
      const section=event.target.closest('.season-registration');
      if(section){
        const roles=rolesValue([...section.querySelectorAll('[data-season-field="role"]:checked')].map(x=>x.value));
        const field=section.querySelector('.dual-keeper-kit');
        if(field)field.hidden=!dualKitNeeded(roles,section.dataset.playerId,section.dataset.seasonId);
      }
    }
    if(event.target.matches('#match-form [data-goal-scorer],#match-form [data-goal-assist]')){event.target.closest('#match-form').dataset.goalEdited='1';drawGoalEditor(readGoalEditor());return;}
    if(event.target.matches('[data-athlete-csi]')){const label=event.target.closest('.athlete-flag')?.querySelector('span');if(label)label.textContent=event.target.checked?'Sì':'No';return;}
    if(event.target.dataset.formationCalled){setFormationCalled(event.target.dataset.formationCalled,event.target.checked);return;}
    if(event.target.matches('select[data-rotation-setting]')){
      const key=event.target.dataset.rotationSetting,value=Number(event.target.value),allowed={half:[20,25,30,35],interval:[5,10,15],maxChanges:[1,2,3,4,5,6]};
      if(allowed[key]?.includes(value)){const draft=ensureFormationDraft();draft.rotation.settings[key]=value;draft.dirty=true;render();}
      return;
    }
    if(event.target.id==='formation-module'){changeFormationModule(event.target.value);return;}
    if(event.target.id==='formation-match'){if(!formationUnsavedGuard()){render();return;}state.formationMatchId=event.target.value;state.formationRecordId='';state.formationNew=false;state.formationDraft=null;render();return;}
    if(event.target.id==='formation-record'){if(event.target.value){if(!switchFormation(event.target.value))render();}else newFormation();return;}
    if(event.target.dataset.formationSlot){changeFormationPlayer(event.target.dataset.formationSlot,event.target.value);return;}
    if(event.target.id==='confirm-match-deletion'){const button=$('#confirm-delete-match-btn');if(button)button.disabled=!event.target.checked;}
    if(event.target.id==='season-select'){if(state.view==='formation'&&!formationUnsavedGuard()){render();return;}if(state.view==='rankings'){state.rankingsAll=event.target.value==='__all__';if(state.rankingsAll){render();analyticsTrackPage();return;}}state.seasonId=event.target.value;state.formationMatchId='';state.formationRecordId='';state.formationNew=false;state.formationDraft=null;render();analyticsTrackPage();}
    else if(event.target.id==='roster-scope'){state.rosterScope=event.target.value;$('#players-tbody').innerHTML=playersTable();}
    else if(event.target.id==='league-csv-file'){const file=event.target.files?.[0];if(file)file.text().then(text=>{const input=$('#league-csv-paste');if(input){input.value=text;state.leagueImport=null;$('#league-import-save').disabled=true;$('#league-import-preview').replaceChildren();}}).catch(e=>toast(safeError(e),true));}
    else if(event.target.id==='csv-file'){const file=event.target.files?.[0];if(file){file.text().then(text=>{const target=$('#csv-paste');if(target){target.value=text;state.importPreview=null;$('#execute-import').disabled=true;$('#import-preview').replaceChildren();}}).catch(e=>toast(safeError(e),true));}}
    else if(event.target.id==='import-season'){state.importPreview=null;$('#execute-import').disabled=true;$('#import-preview').replaceChildren();}
    else if(event.target.id==='status-filter'){state.filter=event.target.value;$('#players-tbody').innerHTML=playersTable();}
    else if(event.target.dataset.inline){saveInline(event.target).catch(e=>toast(safeError(e),true));}
    else if(event.target.dataset.line==='matchRole'){changeMatchRole(event.target);}
    else if(event.target.dataset.line){rosterToggle(event.target);}
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='formation-name'){const draft=ensureFormationDraft();draft.name=event.target.value;draft.dirty=true;const status=document.querySelector('.formation-save-status');if(status)status.textContent='Modifiche non salvate';return;}
    if(event.target.matches('#match-form [data-keeper-allocation]')){
      const form=$('#match-form');
      const row=[...form.querySelectorAll('.roster-entry[data-keeper="1"]')]
        .find(r=>r.dataset.playerId===event.target.dataset.keeperAllocation);
      if(row)row.querySelector('[data-line="goals"]').value=event.target.value;
      keeperAllocationSummary();
    } else if(event.target.matches('#match-form .roster-entry[data-keeper="1"] [data-line="goals"]')){
      const row=event.target.closest('.roster-entry');
      const inputs=[...document.querySelectorAll('#keeper-allocation [data-keeper-allocation]')];
      const twin=inputs.find(i=>i.dataset.keeperAllocation===row?.dataset.playerId);
      if(twin)twin.value=event.target.value;
      keeperAllocationSummary();
    }
    if(event.target.id==='league-csv-paste'){state.leagueImport=null;$('#league-import-save').disabled=true;$('#league-import-preview').replaceChildren();}
    if(event.target.id==='csv-paste'){state.importPreview=null;$('#execute-import').disabled=true;$('#import-preview').replaceChildren();}
    if(event.target.name==='goalsAgainst' && event.target.closest('#match-form'))syncKeeperGoals();
    if(event.target.name==='goalsFor' && event.target.closest('#match-form')){const form=event.target.closest('#match-form');form.dataset.goalEdited='1';drawGoalEditor(readGoalEditor());}
    if(event.target.id==='player-search'){state.search=event.target.value;$('#players-tbody').innerHTML=playersTable();}
  });
  document.addEventListener('click',event=>{
    const head=event.target.closest('th[data-sort]');if(!head)return;
    const key=head.dataset.sort;
    state.sort.dir=state.sort.key===key?-state.sort.dir:1;
    state.sort.key=key;
    render();
  });
  $('#auth-btn').addEventListener('click',auth);
  $('#refresh-btn').addEventListener('click',refreshData);
  render();
  // Pulisce eventuali preferenze/identificatori salvati dalla precedente v1.35.
  try{localStorage.removeItem('expats.analytics.choice.v135');sessionStorage.removeItem('expats.analytics.session.v135');}catch(_){}
  analyticsTrackPage();
  if(CFG.spreadsheetId) restoreGoogleSession();
})();
