"use client";

import { useRef } from "react";

import { fillRecipe, hasSlots, RECIPE_SLOTS, SLOT_HELP, type RecipeSlot } from "@/lib/prompt-recipes";

/** What the preview fills the slots with: a believable example, never real customer data. */
const SAMPLE: Record<RecipeSlot, string> = {
  idea: "a mother pours tea for her children at breakfast",
  brand: "Mama Mboga Foods",
  slogan: "Fresh every morning",
  product: "Kericho Gold Tea",
  product_details: "loose-leaf black tea in a green 500 g tin",
  colours: "deep green and gold",
  character: "Wanjiru (a cheerful woman in her 30s with a yellow headwrap)",
  audience: "young families in Nairobi",
};

const STARTERS = [
  {
    label: "Product hero",
    text: "A premium product photograph of {{product}} ({{product_details}}) for {{brand}}: {{idea}}. Centred on a clean surface, soft studio light, {{colours}} accents, empty space at the top for a headline.",
  },
  {
    label: "Lifestyle moment",
    text: "{{idea}}. {{character}} enjoys {{product}} at home in an East African kitchen, warm morning light, candid and natural, {{colours}} accents in the props, for {{audience}}.",
  },
  {
    label: "Launch teaser (video)",
    text: "A short launch teaser for {{product}} by {{brand}}: {{idea}}. Open close on the packaging, slow push-in, then show it in use, warm cinematic light, {{colours}} accents, ending on the product.",
  },
] as const;

/**
 * A template's prompt, which may be a recipe with slots. Tapping a slot inserts it
 * at the cursor; the preview shows the recipe filled with an example.
 */
export function RecipeField({ id, value, onChange, maxLength = 1500 }: { id: string; value: string; onChange: (v: string) => void; maxLength?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (slot: RecipeSlot) => {
    const el = ref.current;
    const token = `{{${slot}}}`;
    if (!el) return onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}${token}`);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${token}${value.slice(end)}`.slice(0, maxLength);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  const recipe = hasSlots(value);

  return (
    <div>
      <textarea
        ref={ref}
        id={id}
        maxLength={maxLength}
        rows={4}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="input py-2.5"
        placeholder="e.g. Warm natural light, {{product}} centred, {{colours}} accents, space for a headline"
        aria-describedby={`${id}-help`}
      />
      <p id={`${id}-help`} className="mt-1 text-xs text-muted">
        Goes into every prompt made with this template. Tap a slot to fill it from what the person picks; anything they did not pick is left out.
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Slots">
        {RECIPE_SLOTS.map((slot) => (
          <button key={slot} type="button" title={SLOT_HELP[slot]} onClick={() => insert(slot)} className="rounded-full border border-line px-2.5 py-1 font-mono text-xs text-ink hover:border-primary/60">
            {`{{${slot}}}`}
          </button>
        ))}
      </div>
      {!value.trim() && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">Start from:</span>
          {STARTERS.map((s) => (
            <button key={s.label} type="button" onClick={() => onChange(s.text)} className="btn-quiet min-h-[32px] px-3 text-xs">
              {s.label}
            </button>
          ))}
        </div>
      )}
      {recipe && (
        <div className="mt-3 rounded-lg border border-line bg-surface p-3">
          <p className="text-xs font-medium text-muted">Example, filled in</p>
          <p className="mt-1 text-sm text-ink">{fillRecipe(value, SAMPLE)}</p>
        </div>
      )}
    </div>
  );
}
