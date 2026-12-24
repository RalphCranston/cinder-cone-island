/**
 * Manages the start menu, desktop HUD, damage vignette, transient banners,
 * and VR-compatible opponent island health bar canvas helper.
 */
export class HudAndMenu {
  constructor() {
    this.menuOverlay = document.getElementById('menu-overlay');
    this.hudOverlay = document.getElementById('hud-overlay');
    this.hpLabel = document.getElementById('hp-label');
    this.hpFill = document.getElementById('hp-fill');
    this.waveLabel = document.getElementById('wave-label');
    this.windLabel = document.getElementById('wind-label');
    this.toolLabel = document.getElementById('tool-label');
    this.arrowLabel = document.getElementById('arrow-label');
    this.mpLabel = document.getElementById('mp-label');
    this.roomStatus = document.getElementById('room-status');
    this.roomInput = document.getElementById('room-code-input');
    this.damageVignette = document.getElementById('damage-vignette');
    this.spyglassOverlay = document.getElementById('spyglass-overlay');
    this.bannerEl = document.getElementById('banner-msg');

    this.btnSP = document.getElementById('btn-sp');
    this.btnVR = document.getElementById('btn-vr');
    this.btnHostCoop = document.getElementById('btn-host-coop');
    this.btnHostPvp = document.getElementById('btn-host-pvp');
    this.btnJoin = document.getElementById('btn-join');

    this._bannerTimer = null;
    this._vignetteTimer = null;
  }

  bindHandlers({ onSinglePlayer, onHostCoop, onHostPvp, onJoinRoom, onEnterVR }) {
    this.btnSP?.addEventListener('click', () => onSinglePlayer?.());
    this.btnHostCoop?.addEventListener('click', () => onHostCoop?.());
    this.btnHostPvp?.addEventListener('click', () => onHostPvp?.());
    this.btnJoin?.addEventListener('click', () => {
      const code = (this.roomInput?.value || '').trim().toUpperCase();
      if (code.length < 4) {
        this.setRoomStatus('Enter a valid 6-character join code.');
        return;
      }
      onJoinRoom?.(code);
    });
    this.btnVR?.addEventListener('click', () => onEnterVR?.());
  }

  setVRSupported(supported) {
    if (this.btnVR) {
      this.btnVR.style.display = supported ? 'block' : 'none';
    }
  }

  showMenu() {
    this.menuOverlay?.classList.remove('hidden');
    this.hudOverlay?.classList.remove('visible');
  }

  showHUD() {
    this.menuOverlay?.classList.add('hidden');
    this.hudOverlay?.classList.add('visible');
  }

  setRoomStatus(msg) {
    if (this.roomStatus) this.roomStatus.textContent = msg;
  }

  updateHealth(current, max) {
    const pct = Math.max(0, Math.min(100, (current / Math.max(1, max)) * 100));
    if (this.hpLabel) this.hpLabel.textContent = `HP: ${Math.ceil(current)} / ${Math.round(max)}`;
    if (this.hpFill) this.hpFill.style.width = `${pct.toFixed(1)}%`;
  }

  updateWave(wave, remaining) {
    if (this.waveLabel) this.waveLabel.textContent = `Wave ${wave} · Remaining: ${remaining}`;
  }

  updateWind(speed01, angleDeg) {
    const pct = Math.round(speed01 * 100);
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const idx = Math.round((((angleDeg % 360) + 360) % 360) / 45) % 8;
    const sea = speed01 < 0.28 ? 'Calm' : speed01 < 0.6 ? 'Choppy' : 'Rough Swells';
    if (this.windLabel) this.windLabel.textContent = `Wind: ${pct}% ${dirs[idx]} · ${sea}`;
  }

  updateTool(toolMode) {
    if (!this.toolLabel) return;
    if (toolMode === 'Spyglass') this.toolLabel.textContent = '[1] Spyglass (RMB Zoom)';
    else if (toolMode === 'SwordShield') this.toolLabel.textContent = '[3] Sword & Shield';
    else this.toolLabel.textContent = '[2] Bow & Arrow';
  }

  updateArrow(label) {
    if (this.arrowLabel) this.arrowLabel.textContent = label;
  }

  updateMultiplayerStatus(text) {
    if (!this.mpLabel) return;
    if (!text) {
      this.mpLabel.style.display = 'none';
      return;
    }
    this.mpLabel.style.display = 'block';
    this.mpLabel.textContent = text;
  }

  setSpyglassZoom(active) {
    this.spyglassOverlay?.classList.toggle('visible', Boolean(active));
  }

  flashDamage() {
    if (!this.damageVignette) return;
    this.damageVignette.style.opacity = '1';
    clearTimeout(this._vignetteTimer);
    this._vignetteTimer = setTimeout(() => {
      if (this.damageVignette) this.damageVignette.style.opacity = '0';
    }, 220);
  }

  showBanner(text, durationMs = 2600) {
    if (!this.bannerEl) return;
    this.bannerEl.textContent = text;
    this.bannerEl.classList.add('visible');
    clearTimeout(this._bannerTimer);
    if (durationMs > 0) {
      this._bannerTimer = setTimeout(() => {
        this.bannerEl?.classList.remove('visible');
      }, durationMs);
    }
  }
}
