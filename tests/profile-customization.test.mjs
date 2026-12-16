import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { canUseAdvancedProfileCustomization } from '../client/src/lib/planEntitlements.js';
import { normalizePrefs, safeProfileAccent, contrastRatio } from '../client/src/lib/profilePrefs.js';

test('advanced profile customization requires an active Medium, Pro, or Elite plan', () => {
  for (const plan of ['medium', 'pro', 'elite']) {
    assert.equal(canUseAdvancedProfileCustomization({ plan, plan_status: 'active' }), true);
    assert.equal(
      canUseAdvancedProfileCustomization({
        plan,
        plan_status: 'active',
        plan_ends_at: '2000-01-01',
        subscription_grace_until: '2099-01-01',
      }),
      true,
    );
    assert.equal(
      canUseAdvancedProfileCustomization({ plan, plan_status: 'active', plan_ends_at: '2000-01-01' }),
      false,
    );
  }

  assert.equal(canUseAdvancedProfileCustomization({ plan: 'standard', plan_status: 'active' }), false);
  assert.equal(canUseAdvancedProfileCustomization({ plan: 'medium', plan_status: 'cancelled' }), false);
  assert.equal(canUseAdvancedProfileCustomization(null), false);
});

test('profiles without an eligible plan render default appearance but retain privacy settings', () => {
  const prefs = normalizePrefs({
    appearance: {
      theme: 'ember',
      accent: '#123456',
      secondary: '#654321',
      layout: 'showcase',
      bannerStyle: 'contain',
      panelStyle: 'solid',
      githubGraphStyle: 'rounded',
    },
    privacy: { visibility: 'followers', showStats: false },
  }, { allowAdvanced: false });

  assert.deepEqual(prefs.appearance, {
    enabled: false,
    theme: 'xera',
    accent: '#ffffff',
    secondary: '#ffffff',
    layout: 'balanced',
    bannerStyle: 'cover',
    panelStyle: 'glass',
    githubGraphStyle: 'square',
    frame: 'none',
  });
  assert.equal(prefs.privacy.visibility, 'followers');
  assert.equal(prefs.privacy.showStats, false);
});

test('eligible profiles keep their selected advanced appearance', () => {
  const appearance = {
    theme: 'ember',
    accent: '#123456',
    secondary: '#654321',
    layout: 'showcase',
    bannerStyle: 'contain',
    panelStyle: 'solid',
    githubGraphStyle: 'rounded',
    frame: 'or',
  };

  assert.deepEqual(normalizePrefs({ appearance }).appearance, { enabled: true, ...appearance });
});

test('eligible profiles can disable customization while preserving stored choices', () => {
  const raw = {
    appearance: {
      enabled: false,
      theme: 'ember',
      accent: '#123456',
      secondary: '#654321',
      layout: 'showcase',
      bannerStyle: 'contain',
      panelStyle: 'solid',
      githubGraphStyle: 'rounded',
    },
  };

  const off = normalizePrefs(raw, { allowAdvanced: true });
  assert.equal(off.appearance.enabled, false);
  assert.equal(off.appearance.theme, 'xera');
  assert.equal(off.appearance.accent, '#ffffff');
  assert.equal(off.appearance.layout, 'balanced');

  const reenabled = normalizePrefs(
    { appearance: { ...raw.appearance, enabled: true } },
    { allowAdvanced: true },
  );
  assert.equal(reenabled.appearance.enabled, true);
  assert.equal(reenabled.appearance.accent, '#123456');
  assert.equal(reenabled.appearance.layout, 'showcase');
});

test('ineligible profiles do not expose stored custom appearance', () => {
  const prefs = normalizePrefs({
    appearance: {
      enabled: true,
      accent: '#123456',
      secondary: '#654321',
      layout: 'showcase',
      bannerStyle: 'soft',
      panelStyle: 'minimal',
      githubGraphStyle: 'rounded',
    },
  }, { allowAdvanced: false });

  assert.equal(prefs.appearance.enabled, false);
  assert.deepEqual(
    {
      theme: prefs.appearance.theme,
      accent: prefs.appearance.accent,
      secondary: prefs.appearance.secondary,
      layout: prefs.appearance.layout,
      bannerStyle: prefs.appearance.bannerStyle,
      panelStyle: prefs.appearance.panelStyle,
      githubGraphStyle: prefs.appearance.githubGraphStyle,
    },
    {
      theme: 'xera',
      accent: '#ffffff',
      secondary: '#ffffff',
      layout: 'balanced',
      bannerStyle: 'cover',
      panelStyle: 'glass',
      githubGraphStyle: 'square',
    },
  );
});

test('profile settings and public profile share appearance layout classes and preview', () => {
  const settings = fs.readFileSync(new URL('../client/src/pages/ProfileSettings.jsx', import.meta.url), 'utf8');
  const profile = fs.readFileSync(new URL('../client/src/pages/Profile.jsx', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../client/src/styles/pages.css', import.meta.url), 'utf8');

  assert.match(settings, /ps-appearance-preview\$\{hasColors \? ' has-profile-color' : ''\} is-layout-\$\{a\.layout\} is-panel-\$\{a\.panelStyle\} is-banner-\$\{a\.bannerStyle\}/);
  assert.match(profile, /is-layout-\$\{prefs\.appearance\.layout\} is-panel-\$\{prefs\.appearance\.panelStyle\}/);
  assert.match(profile, /profile-cover is-\$\{prefs\.appearance\.bannerStyle\}/);
  assert.match(settings, /profile_preferences: advancedCustomizationEnabled[\s\S]*appearance: user\.profile_preferences\?\.appearance/);
  assert.match(styles, /\.ps-appearance-preview\.is-layout-showcase/);
  assert.match(styles, /\.ps-appearance-preview\.is-layout-compact/);
  assert.match(styles, /\.profile-cover\.is-soft/);
  assert.match(styles, /\.profile-page\.is-layout-showcase/);
  assert.match(styles, /\.profile-page\.is-layout-compact/);
  assert.match(styles, /\.profile-page\.is-panel-glass/);
  assert.match(styles, /\.profile-page\.is-panel-solid/);
  assert.match(styles, /\.profile-page\.is-panel-minimal/);
});

test('custom and preset accents produce contrast-safe text colors in light and dark modes', () => {
  for (const accent of ['#10b981', '#e5e7eb', '#71717a', '#123456', '#ffffff', '#000000']) {
    for (const theme of ['dark', 'light']) {
      const safe = safeProfileAccent(accent, theme);
      const target = theme === 'light' ? '#ffffff' : '#050505';
      assert.equal(contrastRatio(safe, target) >= 4.5, true, `${accent} on ${theme}`);
    }
  }
});

test('appearance preview includes representative bio stats and GitHub graph style', () => {
  const settings = fs.readFileSync(new URL('../client/src/pages/ProfileSettings.jsx', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../client/src/styles/pages.css', import.meta.url), 'utf8');
  assert.match(settings, /ps-appearance-preview-bio/);
  assert.match(settings, /ps-appearance-preview-stats/);
  assert.match(settings, /ps-preview-contribution-grid is-\$\{a\.githubGraphStyle\}/);
  assert.match(settings, /scrollIntoView/);
  assert.match(styles, /\.ps-appearance-preview \.avatar\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1;/);
  assert.match(styles, /\.ps-nav[\s\S]*overflow-x:\s*auto/);
  assert.match(styles, /@media \(max-width: 719px\)[\s\S]*is-layout-showcase/);
});

test('appearance preview scopes card styles and adapts showcase at tablet widths', () => {
  const styles = fs.readFileSync(new URL('../client/src/styles/pages.css', import.meta.url), 'utf8');
  assert.match(styles, /\.ps-appearance-preview-cards > \.ps-preview-card/);
  assert.doesNotMatch(styles, /\.ps-appearance-preview-cards\s+span\s*\{/);
  assert.match(styles, /@media \(min-width: 640px\) and \(max-width: 899px\)[\s\S]*is-layout-showcase/);
  assert.match(styles, /@media \(max-width: 639px\)[\s\S]*ps-preview-contribution-grid/);
});

test('app-wide atmosphere and database guard include enable state and entitlement', () => {
  const app = fs.readFileSync(new URL('../client/src/App.jsx', import.meta.url), 'utf8');
  const settings = fs.readFileSync(new URL('../client/src/pages/ProfileSettings.jsx', import.meta.url), 'utf8');
  const base = fs.readFileSync(new URL('../client/src/styles/base.css', import.meta.url), 'utf8');
  const layout = fs.readFileSync(new URL('../client/src/styles/layout.css', import.meta.url), 'utf8');
  const guard = fs.readFileSync(new URL('../sql/20261204150000_profile_appearance_subscription_guard.sql', import.meta.url), 'utf8');

  assert.match(app, /function AccountAmbientTheme/);
  assert.match(app, /--profile-ambient-primary/);
  assert.match(app, /--profile-ambient-secondary/);
  assert.match(app, /hasProfileColors\(prefs\.appearance, uiTheme\)/);
  assert.match(settings, /label="Utiliser ma personnalisation de profil"/);
  assert.match(settings, /\.\.\.rawAppearance/);
  assert.match(base, /--profile-ambient-primary/);
  assert.match(base, /background-attachment:\s*fixed/);
  assert.match(layout, /\.app\s*\{[^}]*--profile-ambient-primary/);
  assert.match(layout, /\.app\s*\{[^}]*--profile-ambient-secondary/);
  assert.match(guard, /p_appearance ->> 'enabled'/);
  assert.match(guard, /COALESCE\(NEW\.plan,/);
  assert.match(guard, /customizationEnabled/);
});
