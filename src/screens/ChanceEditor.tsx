/**
 * 찬스 목록 고치기 (부모님) — 규칙 문서 4·5번
 *  - 손잡이(⋮⋮)를 잡고 끌어서: 다른 단계로 옮기기, 같은 단계 안에서 순서 바꾸기
 *  - 찬스를 누르면: 이모지·이름·설명·단계·숨기기·삭제
 *  - 단계마다: 가격, 구매 제한, 유효기간
 *  - 저장하면 다른 기기에도 맞춰짐 (src/ace/chances.ts, prefs.ts 15번). 이미 산 쿠폰은 산 때 그대로.
 */
import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, EyeOff, GripVertical, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  DndContext, DragEndEvent, DragOverEvent, DragOverlay, DragStartEvent, PointerSensor, closestCorners,
  useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Chance, ChanceSet, Tier, TierInfo, currentChanceSet, defaultChanceSet, saveChanceSet } from '../ace/chances';
import { AceSaveBar, confirmLeave } from '../ace/SaveBar';
import { toast } from '../ui';

const TIER_COLOR: Record<Tier, string> = { light: 'bg-sky-50 border-sky-200', mid: 'bg-emerald-50 border-emerald-200', big: 'bg-amber-50 border-amber-200', special: 'bg-rose-50 border-rose-200' };
const EMOJIS = ['🎁', '📖', '📚', '🛁', '🍽️', '🍪', '🍦', '🍕', '🥐', '🧁', '🛝', '🚂', '⚽', '🚲', '🎨', '🧩', '🧱', '🏗️', '🎮', '📱', '📺', '🎬', '🎤', '🧑‍🍳', '🛒', '🏪', '🎠', '🎡', '🔬', '🏊', '🏕️', '🐶', '👫', '🌙', '⭐', '🎈'];
const containerId = (t: Tier) => `tier:${t}`;

/** 끌 수 있는 찬스 한 줄 */
function Row({ c, onOpen, ghost = false }: { c: Chance; onOpen?: () => void; ghost?: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: c.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`bg-white rounded-xl border border-slate-200 flex items-center gap-1 pr-3 ${isDragging && !ghost ? 'opacity-30' : ''} ${c.hidden ? 'opacity-60' : ''}`}>
      <button ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`${c.name} 옮기기`}
        className="h-14 w-11 flex items-center justify-center text-slate-300 cursor-grab active:cursor-grabbing shrink-0" style={{ touchAction: 'none' }}>
        <GripVertical size={20} />
      </button>
      <button onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3 py-2 text-left">
        <span className="text-2xl shrink-0">{c.emoji}</span>
        <span className="min-w-0">
          <span className="font-black text-slate-800 text-sm flex items-center gap-1.5">{c.name}{c.hidden && <EyeOff size={13} className="text-slate-400" />}</span>
          <span className="block text-[11px] text-slate-400 truncate">{c.desc}</span>
        </span>
      </button>
    </div>
  );
}

/** 단계 칸 (비어 있어도 놓을 수 있게) */
function TierBox({ t, children }: { t: TierInfo; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: containerId(t.id) });
  return <div ref={setNodeRef} className={`space-y-2 min-h-16 rounded-xl p-1 transition-colors ${isOver ? 'bg-white/70' : ''}`}>{children}</div>;
}

export default function ChanceEditor({ onBack }: { onBack: () => void }) {
  const [saved, setSaved] = useState<ChanceSet>(() => currentChanceSet());
  const [draft, setDraft] = useState<ChanceSet>(() => currentChanceSet());
  const [edit, setEdit] = useState<{ c: Chance; isNew: boolean } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const byTier = useMemo(() => Object.fromEntries(draft.tiers.map(t => [t.id, draft.chances.filter(c => c.tier === t.id)])) as Record<Tier, Chance[]>, [draft]);

  const tierOf = (id: string): Tier | null => {
    if (id.startsWith('tier:')) return id.slice(5) as Tier;
    return draft.chances.find(c => c.id === id)?.tier || null;
  };

  // ── 끌기 ──
  const onDragStart = (e: DragStartEvent) => setDragId(String(e.active.id));
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return;
    const a = String(active.id), o = String(over.id);
    const from = tierOf(a), to = tierOf(o);
    if (!from || !to || from === to) return;
    // 다른 단계로 넘어감: 단계를 바꾸고 놓인 자리 앞으로
    setDraft(d => {
      const list = d.chances.filter(c => c.id !== a);
      const moved = { ...d.chances.find(c => c.id === a)!, tier: to };
      let idx = o.startsWith('tier:') ? -1 : list.findIndex(c => c.id === o);
      if (idx < 0) { const lastOfTier = list.map(c => c.tier).lastIndexOf(to); idx = lastOfTier + 1; }
      list.splice(idx, 0, moved);
      return { ...d, chances: list };
    });
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragId(null);
    if (!over) return;
    const a = String(active.id), o = String(over.id);
    if (a === o || o.startsWith('tier:')) return;
    setDraft(d => {
      const i = d.chances.findIndex(c => c.id === a), j = d.chances.findIndex(c => c.id === o);
      if (i < 0 || j < 0 || d.chances[i].tier !== d.chances[j].tier) return d;
      return { ...d, chances: arrayMove(d.chances, i, j) };
    });
  };

  // ── 단계 설정 ──
  const setTier = (id: Tier, patch: Partial<TierInfo>) => setDraft(d => ({ ...d, tiers: d.tiers.map(t => (t.id === id ? { ...t, ...patch } : t)) }));

  // ── 찬스 편집 ──
  const openNew = (tier: Tier) => setEdit({ c: { id: `c-${Date.now().toString(36)}`, tier, emoji: '🎁', name: '', desc: '' }, isNew: true });
  const commitEdit = () => {
    if (!edit) return;
    const c = { ...edit.c, name: edit.c.name.trim(), desc: edit.c.desc.trim(), emoji: edit.c.emoji.trim() || '🎁' };
    if (!c.name) { toast('찬스 이름을 넣어 주세요'); return; }
    setDraft(d => {
      if (edit.isNew) {
        const list = [...d.chances];
        const last = list.map(x => x.tier).lastIndexOf(c.tier);
        list.splice(last + 1, 0, c);
        return { ...d, chances: list };
      }
      const old = d.chances.find(x => x.id === c.id);
      if (old && old.tier !== c.tier) {   // 단계를 바꿨으면 그 단계 끝으로
        const list = d.chances.filter(x => x.id !== c.id);
        const last = list.map(x => x.tier).lastIndexOf(c.tier);
        list.splice(last + 1, 0, c);
        return { ...d, chances: list };
      }
      return { ...d, chances: d.chances.map(x => (x.id === c.id ? c : x)) };
    });
    setEdit(null);
  };
  const removeEdit = () => {
    if (!edit) return;
    if (!window.confirm(`‘${edit.c.name}’ 찬스를 지울까요?\n(이미 산 쿠폰은 그대로 남아요. 잠시 빼 두려면 ‘숨기기’를 쓰세요)`)) return;
    setDraft(d => ({ ...d, chances: d.chances.filter(x => x.id !== edit.c.id) }));
    setEdit(null);
  };

  // ── 저장 ──
  const save = () => {
    for (const t of draft.tiers) {
      if (!Number.isInteger(t.price) || t.price < 1 || t.price > 9999) { toast(`${t.name} 가격을 1~9999 사이로 넣어 주세요`); return; }
      if (t.expiryDays !== null && (!Number.isInteger(t.expiryDays) || t.expiryDays < 1 || t.expiryDays > 365)) { toast(`${t.name} 유효기간을 1~365일로 넣거나 ‘없음’으로 해 주세요`); return; }
    }
    saveChanceSet(draft);
    const now = currentChanceSet();
    setSaved(now); setDraft(now);
    toast('찬스 목록을 저장했어요. 다른 기기에도 맞춰져요');
  };
  const resetDefault = () => {
    if (!window.confirm('처음 찬스 목록과 단계 설정으로 되돌릴까요?\n(저장하기를 눌러야 적용돼요)')) return;
    setDraft(defaultChanceSet());
  };
  const back = () => { if (confirmLeave()) onBack(); };
  const dragging = dragId ? draft.chances.find(c => c.id === dragId) : null;

  return (
    <div className="min-h-[100dvh] bg-slate-50">
      <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-slate-200 px-4 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button onClick={back} className="p-2 hover:bg-slate-100 rounded-full" aria-label="부모님 화면으로"><ChevronLeft size={22} className="text-slate-600" /></button>
          <h2 className="font-bold text-slate-900">찬스 목록 고치기</h2>
        </div>
        <button onClick={resetDefault} className="text-xs font-bold text-slate-500 flex items-center gap-1 px-3 py-2 rounded-xl hover:bg-slate-100"><RotateCcw size={14} />처음 목록으로</button>
      </header>

      <main className="p-4 max-w-5xl mx-auto space-y-3">
        <p className="text-xs text-slate-500 leading-relaxed px-1">
          왼쪽 <GripVertical size={12} className="inline -mt-0.5" /> 손잡이를 잡고 끌면 다른 단계로 옮기거나 순서를 바꿀 수 있어요. 찬스를 누르면 이름·설명·이모지를 고쳐요.
          가격·구매 제한·유효기간은 앞으로 사는 쿠폰부터 적용되고, 이미 산 쿠폰은 산 때 그대로예요.
        </p>
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
          <div className="grid gap-3 landscape:grid-cols-2 lg:grid-cols-2">
            {draft.tiers.map(t => (
              <section key={t.id} className={`rounded-2xl border-2 p-3 space-y-3 ${TIER_COLOR[t.id]}`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-black text-slate-800">{t.name} <span className="text-xs font-bold text-slate-400">{byTier[t.id].filter(c => !c.hidden).length}개</span></h3>
                  <button onClick={() => openNew(t.id)} className="text-xs font-black text-trust-700 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1 active:scale-95"><Plus size={14} />추가</button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] font-bold text-slate-500">
                  <label className="space-y-1">가격 (별)
                    <input type="number" inputMode="numeric" min={1} value={t.price} onChange={e => setTier(t.id, { price: Math.round(Number(e.target.value) || 0) })}
                      className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-black text-slate-800" />
                  </label>
                  <label className="space-y-1">구매 제한
                    <select value={t.limit || ''} onChange={e => setTier(t.id, { limit: (e.target.value || null) as TierInfo['limit'] })}
                      className="w-full h-9 rounded-lg border border-slate-200 bg-white px-1 text-sm font-bold text-slate-800">
                      <option value="">없음</option><option value="week">주 1개</option><option value="month">월 1개</option>
                    </select>
                  </label>
                  <label className="space-y-1">유효기간 (일)
                    <input type="number" inputMode="numeric" min={1} placeholder="없음" value={t.expiryDays ?? ''}
                      onChange={e => setTier(t.id, { expiryDays: e.target.value === '' ? null : Math.round(Number(e.target.value) || 0) })}
                      className="w-full h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-black text-slate-800 placeholder:text-slate-300 placeholder:font-bold" />
                  </label>
                </div>
                <SortableContext id={containerId(t.id)} items={byTier[t.id].map(c => c.id)} strategy={verticalListSortingStrategy}>
                  <TierBox t={t}>
                    {byTier[t.id].map(c => <Row key={c.id} c={c} onOpen={() => setEdit({ c: { ...c }, isNew: false })} />)}
                    {byTier[t.id].length === 0 && <div className="h-14 rounded-xl border-2 border-dashed border-slate-300 flex items-center justify-center text-xs font-bold text-slate-400">여기에 끌어다 놓기</div>}
                  </TierBox>
                </SortableContext>
              </section>
            ))}
          </div>
          <DragOverlay>
            {dragging ? (
              <div className="bg-white rounded-xl border-2 border-trust-400 shadow-xl flex items-center gap-3 px-3 py-2">
                <GripVertical size={20} className="text-slate-400" /><span className="text-2xl">{dragging.emoji}</span><span className="font-black text-sm text-slate-800">{dragging.name}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      </main>

      <AceSaveBar dirty={dirty} onSave={save} onRevert={() => setDraft(saved)} label="찬스 목록이 바뀌었어요" />

      {/* 찬스 편집 창 */}
      <AnimatePresence>
        {edit && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6" onClick={() => setEdit(null)}>
            <motion.div initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={{ type: 'spring', damping: 22 }}
              onClick={e => e.stopPropagation()}
              className="bg-white w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-t-[2rem] sm:rounded-[2rem] p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-black text-slate-900">{edit.isNew ? '새 찬스' : '찬스 고치기'}</h3>
                <button onClick={() => setEdit(null)} aria-label="닫기" className="w-9 h-9 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center"><X size={18} /></button>
              </div>
              <div className="flex gap-3 items-end">
                <label className="text-[11px] font-bold text-slate-500 space-y-1 w-20">이모지
                  <input value={edit.c.emoji} onChange={e => setEdit({ ...edit, c: { ...edit.c, emoji: e.target.value } })}
                    className="w-full h-12 rounded-xl border border-slate-200 text-center text-2xl" />
                </label>
                <label className="text-[11px] font-bold text-slate-500 space-y-1 flex-1">이름
                  <input value={edit.c.name} maxLength={16} placeholder="예: 보드게임" onChange={e => setEdit({ ...edit, c: { ...edit.c, name: e.target.value } })}
                    className="w-full h-12 rounded-xl border border-slate-200 px-3 font-black text-slate-800" />
                </label>
              </div>
              <div className="grid grid-cols-9 gap-1">
                {EMOJIS.map(em => (
                  <button key={em} onClick={() => setEdit({ ...edit, c: { ...edit.c, emoji: em } })}
                    className={`h-9 rounded-lg text-xl ${edit.c.emoji === em ? 'bg-trust-100 ring-2 ring-trust-400' : 'bg-slate-50'}`}>{em}</button>
                ))}
              </div>
              <label className="block text-[11px] font-bold text-slate-500 space-y-1">설명
                <input value={edit.c.desc} maxLength={40} placeholder="예: 저녁에 보드게임 한 판 같이 하기" onChange={e => setEdit({ ...edit, c: { ...edit.c, desc: e.target.value } })}
                  className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm text-slate-700" />
              </label>
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500">단계</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {draft.tiers.map(t => (
                    <button key={t.id} onClick={() => setEdit({ ...edit, c: { ...edit.c, tier: t.id } })}
                      className={`py-2 rounded-xl text-xs font-black border-2 ${edit.c.tier === t.id ? 'border-trust-500 bg-trust-50 text-trust-700' : 'border-slate-200 text-slate-500'}`}>
                      {t.name.replace(' 찬스', '')}<br /><span className="font-bold">⭐{t.price}</span>
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3">
                <span className="text-sm font-bold text-slate-700 flex items-center gap-2"><EyeOff size={16} className="text-slate-400" />숨기기 <span className="text-[11px] text-slate-400 font-medium">가게에 안 보여요</span></span>
                <input type="checkbox" checked={!!edit.c.hidden} onChange={e => setEdit({ ...edit, c: { ...edit.c, hidden: e.target.checked || undefined } })} className="w-5 h-5 accent-trust-600" />
              </label>
              <div className="flex gap-2">
                {!edit.isNew && (
                  <button onClick={removeEdit} className="px-4 py-3.5 rounded-2xl bg-rose-50 text-rose-600 font-black flex items-center gap-1"><Trash2 size={16} />지우기</button>
                )}
                <button onClick={commitEdit} className="flex-1 py-3.5 rounded-2xl bg-trust-600 text-white font-black active:scale-95 transition-transform">{edit.isNew ? '추가하기' : '고치기'}</button>
              </div>
              <p className="text-[11px] text-slate-400 text-center">고친 뒤 화면 아래 ‘저장하기’를 눌러야 적용돼요</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
