import { useEffect, useState } from 'react';
import { text } from '../i18n/text';
import { applyPreferences, Preferences, readPreferences, savePreferences, surfaces, themes, watchSystemTheme } from '../lib/preferences';
import { Popover } from './Glass';
import { AppearanceIcon } from './icons';
import { Thumb } from './motion';

const t = text.appearance;

function Choice<T extends string>({ name, legend, value, options, labels, onChange }: { name: string; legend: string; value: T; options: readonly T[]; labels: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <fieldset className="choice">
      <legend>{legend}</legend>
      <div className="segmented segmented-stack">
        {options.map((option) => (
          <label key={option}>
            {option === value && <Thumb id={`thumb-${name}`} />}
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
            <span>{labels[option]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AppearanceMenu() {
  const [preferences, setPreferences] = useState(readPreferences);

  useEffect(() => {
    applyPreferences(preferences);
    if (preferences.theme !== 'system') return;
    return watchSystemTheme(() => applyPreferences(preferences));
  }, [preferences]);

  const change = (patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    savePreferences(next);
    setPreferences(next);
  };

  return (
    <Popover label={t.menu} triggerClass="btn btn-ghost btn-round" trigger={<AppearanceIcon />}>
      <Choice name="theme" legend={t.theme} value={preferences.theme} options={themes} labels={t.themes} onChange={(theme) => change({ theme })} />
      <Choice name="surface" legend={t.surface} value={preferences.surface} options={surfaces} labels={t.surfaces} onChange={(surface) => change({ surface })} />
    </Popover>
  );
}
