"use client";

import { useState } from "react";
import "@/lib/caption-fonts"; // registers the self-hosted fonts, so the font buttons below show each font itself
import { ACCENTS, CAPTION_ANIMS, CAPTION_FONTS, CAPTION_PRESETS, FONT_MOODS, fontFamily, fontOf, TEXT_COLORS, type CaptionStyle, type FontMood } from "@/lib/edit";
import { chip, chipOff, chipOn, Slider, Switch } from "./editor-ui";

// Everything about how one text of a clip looks (its font, box, colours, motion, outline…), CapCut's text panel.
// The same panel serves the hook card, the captions and the watermark.

const BOXED = ["kotak", "bubble", "merah"];

function Colors({ value, list, onPick, label, auto }: { value: string | null | undefined; list: readonly string[]; onPick: (c: string | null) => void; label: string; auto?: string }) {
  return (
    <div className="space-y-1.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {auto ? (
          <button type="button" onClick={() => onPick(null)} aria-pressed={!value} className={`h-7 rounded-md border px-2 text-[11px] ${!value ? chipOn : chipOff}`}>
            {auto}
          </button>
        ) : null}
        {list.map((c) => (
          <button key={c} type="button" onClick={() => onPick(c)} aria-label={`${label} ${c}`} aria-pressed={value === c} className={`size-7 rounded-md border-2 ${value === c ? "border-primary" : "border-transparent ring-1 ring-border"}`} style={{ background: c }} />
        ))}
        <label title="Warna lain" className="relative size-7 cursor-pointer overflow-hidden rounded-md ring-1 ring-border" style={{ background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)" }}>
          <input type="color" value={value ?? "#ffffff"} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${label}: warna lain`} />
        </label>
      </div>
    </div>
  );
}

export function TextPanel({ value: s, onChange, karaoke = false }: { value: CaptionStyle; onChange: (patch: Partial<CaptionStyle>) => void; karaoke?: boolean }) {
  const [mood, setMood] = useState<FontMood>(() => fontOf(s.font).mood);
  const font = fontOf(s.font);
  const fonts = CAPTION_FONTS.filter((f) => f.mood === mood && !f.hidden);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <span className="mr-auto text-[12px] font-semibold">Font</span>
          {FONT_MOODS.map((m) => (
            <button key={m.id} type="button" aria-pressed={mood === m.id} onClick={() => setMood(m.id)} className={`h-6 rounded-md px-2 text-[11px] ${mood === m.id ? "bg-primary/12 text-brand-light" : "text-muted-foreground hover:bg-accent"}`}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Font">
          {fonts.map((f) => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={s.font === f.id}
              onClick={() => onChange({ font: f.id, light: f.light ? s.light : false })}
              className={`truncate rounded-lg border px-2 py-1.5 text-left text-[15px] leading-tight ${s.font === f.id ? "border-primary bg-primary/8" : "bg-background hover:bg-accent/60"}`}
              style={{ fontFamily: fontFamily(f.id), fontWeight: f.weight, fontStyle: f.italic ? "italic" : undefined }}
              title={f.label}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={s.upper} onClick={() => onChange({ upper: !s.upper })} className={`${chip} h-7 px-2.5 ${s.upper ? chipOn : chipOff}`}>
            HURUF BESAR
          </button>
          {font.light ? (
            <button type="button" aria-pressed={!!s.light} onClick={() => onChange({ light: !s.light })} className={`${chip} h-7 px-2.5 ${s.light ? chipOn : chipOff}`}>
              Lebih tipis
            </button>
          ) : null}
        </div>
      </div>

      <div className="space-y-2">
        <span className="text-[12px] font-semibold">Gaya</span>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Gaya teks">
          {CAPTION_PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={s.preset === p.id} onClick={() => onChange({ preset: p.id })} className={`${chip} h-7 px-2.5 ${s.preset === p.id ? chipOn : chipOff}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <Colors label="Warna teks" value={s.color} list={TEXT_COLORS} onPick={(color) => onChange({ color })} auto="Bawaan" />
        {BOXED.includes(s.preset) ? <Colors label="Warna kotak" value={s.box} list={["#ffffff", "#111111", "#ffe03d", "#e11d2e", "#7c3aed", "#1d4ed8", "#ffc4e1"]} onPick={(box) => onChange({ box })} auto="Bawaan" /> : null}
        {karaoke && s.karaoke ? <Colors label="Warna sorot" value={s.accent} list={ACCENTS} onPick={(c) => onChange({ accent: c ?? ACCENTS[0] })} /> : null}
      </div>

      <div className="space-y-2">
        <span className="text-[12px] font-semibold">Animasi</span>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Animasi masuk">
          {CAPTION_ANIMS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={s.anim === a.id} onClick={() => onChange({ anim: a.id })} className={`${chip} h-7 px-2.5 ${s.anim === a.id ? chipOn : chipOff}`}>
              {a.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 rounded-lg border bg-background px-2.5 py-2">
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium">Animasi keluar</span>
            <span className="block text-[11px] text-muted-foreground">{s.anim === "none" || s.anim === "pantul" ? "Memudar di akhir" : "Kebalikan dari animasi masuk"}</span>
          </span>
          <Switch on={s.out} onToggle={() => onChange({ out: !s.out })} label="Animasi keluar" />
        </div>
      </div>

      <div className="space-y-2.5">
        <span className="text-[12px] font-semibold">Detail</span>
        <Slider label="Ukuran" min={1.5} max={25} step={0.1} value={Math.round(s.size * 1000) / 10} shown={`${(s.size * 100).toFixed(1)}%`} onChange={(v) => onChange({ size: v / 100 })} />
        <Slider label="Outline" min={0} max={30} step={1} value={Math.round((s.stroke ?? 0) * 100)} shown={s.stroke ? `${Math.round(s.stroke * 100)}` : "bawaan"} onChange={(v) => onChange({ stroke: v ? v / 100 : null })} />
        <Slider label="Bayangan" min={0} max={100} step={5} value={Math.round((s.shadow ?? 0) * 100)} shown={s.shadow != null ? `${Math.round(s.shadow * 100)}%` : "bawaan"} onChange={(v) => onChange({ shadow: v / 100 })} />
        <Slider label="Jarak huruf" min={-5} max={30} step={1} value={Math.round((s.spacing ?? 0) * 100)} shown={`${Math.round((s.spacing ?? 0) * 100)}`} onChange={(v) => onChange({ spacing: v / 100 })} />
        <Slider label="Jarak baris" min={90} max={160} step={5} value={Math.round((s.lineHeight ?? 1.15) * 100)} shown={(s.lineHeight ?? 1.15).toFixed(2)} onChange={(v) => onChange({ lineHeight: v / 100 })} />
      </div>
    </div>
  );
}
