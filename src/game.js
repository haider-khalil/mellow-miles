  (() => {
    // =========================================================================
    // 1. PROCEDURAL WEB AUDIO ENGINE (ENGINE, WIND, TIRE SCREECH & LAHORE RADIO)
    // =========================================================================
    class SoundEngine {
      constructor() {
        this.ctx = null;
        this.enabled = false;
        this.engineOsc = null;
        this.engineSubOsc = null;
        this.engineGain = null;
        this.windGain = null;
        this.screechOsc = null;
        this.screechGain = null;
        this.radioOsc1 = null;
        this.radioOsc2 = null;
        this.radioGain = null;
        this.rainGain = null;
        this.sirenOsc = null;
        this.sirenGain = null;
        this.radioMode = 'off';
        this.masterGain = null;
        this.volume = 0.55;
        this.engineSamples = [];
        this.engineSampleGains = [];
        this.roadSample = null;
        this.roadSampleGain = null;
        this.ambientSample = null;
        this.ambientSampleGain = null;
        this.scrapeSample = null;
        this.scrapeSampleGain = null;
        this.sampleLoaded = false;
        this.cityHornTimer = 0;
      }

      init() {
        if (this.ctx) return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.0;
        this.masterGain.connect(this.ctx.destination);

        // Warm Engine Oscillator
        this.engineOsc = this.ctx.createOscillator();
        this.engineSubOsc = this.ctx.createOscillator();
        this.engineOsc.type = 'sawtooth';
        this.engineSubOsc.type = 'triangle';
        this.engineOsc.frequency.value = 52;
        this.engineSubOsc.frequency.value = 26;

        const engineFilter = this.ctx.createBiquadFilter();
        engineFilter.type = 'lowpass';
        engineFilter.frequency.value = 180;

        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.14;

        this.engineOsc.connect(engineFilter);
        this.engineSubOsc.connect(engineFilter);
        engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.masterGain);

        this.engineOsc.start();
        this.engineSubOsc.start();

        // Pink-ish Wind & Tire Noise
        const bufferSize = this.ctx.sampleRate * 2;
        const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.96300 * b1 + white * 0.2965164;
          b2 = 0.57000 * b2 + white * 1.0526913;
          output[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
        }

        const whiteNoise = this.ctx.createBufferSource();
        whiteNoise.buffer = noiseBuffer;
        whiteNoise.loop = true;

        const windFilter = this.ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 340;
        windFilter.Q.value = 0.8;

        this.windGain = this.ctx.createGain();
        this.windGain.gain.value = 0.03;

        whiteNoise.connect(windFilter);
        windFilter.connect(this.windGain);
        this.windGain.connect(this.masterGain);
        whiteNoise.start();

        // Drift Tire Screech Oscillator
        this.screechOsc = this.ctx.createOscillator();
        this.screechOsc.type = 'triangle';
        this.screechOsc.frequency.value = 760;
        const screechFilter = this.ctx.createBiquadFilter();
        screechFilter.type = 'bandpass';
        screechFilter.frequency.value = 920;
        screechFilter.Q.value = 4.0;
        this.screechGain = this.ctx.createGain();
        this.screechGain.gain.value = 0.0;
        this.screechOsc.connect(screechFilter);
        screechFilter.connect(this.screechGain);
        this.screechGain.connect(this.masterGain);
        this.screechOsc.start();

        // Ambient FM Radio Synth Pad (Sufi Raag / Canal Lo-Fi)
        this.radioOsc1 = this.ctx.createOscillator();
        this.radioOsc2 = this.ctx.createOscillator();
        this.radioOsc1.type = 'sine';
        this.radioOsc2.type = 'triangle';
        const radioFilter = this.ctx.createBiquadFilter();
        radioFilter.type = 'lowpass';
        radioFilter.frequency.value = 420;
        this.radioGain = this.ctx.createGain();
        this.radioGain.gain.value = 0.0;
        this.radioOsc1.connect(radioFilter);
        this.radioOsc2.connect(radioFilter);
        radioFilter.connect(this.radioGain);
        this.radioGain.connect(this.masterGain);
        this.radioOsc1.start();
        this.radioOsc2.start();

        // Monsoon Rain Ambience (Filtered Pink Noise)
        const rainFilter = this.ctx.createBiquadFilter();
        rainFilter.type = 'lowpass';
        rainFilter.frequency.value = 1100;
        this.rainGain = this.ctx.createGain();
        this.rainGain.gain.value = 0.0;
        const rainSource = this.ctx.createBufferSource();
        rainSource.buffer = noiseBuffer;
        rainSource.loop = true;
        rainSource.connect(rainFilter);
        rainFilter.connect(this.rainGain);
        this.rainGain.connect(this.masterGain);
        rainSource.start();

        // Police Pursuit Siren Synth
        this.sirenOsc = this.ctx.createOscillator();
        this.sirenOsc.type = 'sine';
        this.sirenOsc.frequency.value = 660;
        this.sirenGain = this.ctx.createGain();
        this.sirenGain.gain.value = 0.0;
        this.sirenOsc.connect(this.sirenGain);
        this.sirenGain.connect(this.masterGain);
        this.sirenOsc.start();
        this.loadAssets();
      }

      async loadAssets() {
        if (!this.ctx || this.sampleLoaded) return;
        this.sampleLoaded = true;
        const play = async (name, loop = false, gainValue = 0.08) => {
          const url = `./assets/audio/${name}.ogg`;
          try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
            const source = this.ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = loop;
            const gain = this.ctx.createGain();
            gain.gain.value = gainValue;
            source.connect(gain);
            gain.connect(this.masterGain);
            source.start();
            return { source, gain };
          } catch (error) {
            const fallback = `./assets/audio/${name}.m4a`;
            try {
              const response = await fetch(fallback);
              if (!response.ok) throw error;
              const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
              const source = this.ctx.createBufferSource();
              source.buffer = buffer;
              source.loop = loop;
              const gain = this.ctx.createGain();
              gain.gain.value = gainValue;
              source.connect(gain);
              gain.connect(this.masterGain);
              source.start();
              return { source, gain };
            } catch (fallbackError) {
              return null;
            }
          }
        };

        for (const name of ['engine_idle', 'engine_low', 'engine_mid', 'engine_high']) {
          const sample = await play(name, true, 0);
          if (sample) {
            this.engineSamples.push(sample.source);
            this.engineSampleGains.push(sample.gain);
          }
        }
        this.roadSample = await play('road', true, 0);
        this.roadSampleGain = this.roadSample?.gain || null;
        this.ambientSample = await play('ambient', true, 0);
        this.ambientSampleGain = this.ambientSample?.gain || null;
        this.scrapeSample = await play('scrape', true, 0);
        this.scrapeSampleGain = this.scrapeSample?.gain || null;
      }

      playOne(name, gainValue = 0.16, pan = null) {
        if (!this.ctx || !this.enabled) return;
        fetch(`./assets/audio/${name}.ogg`).then(async response => {
          if (!response.ok) return;
          const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
          const source = this.ctx.createBufferSource();
          source.buffer = buffer;
          const gain = this.ctx.createGain();
          gain.gain.value = gainValue;
          if (pan) {
            const panner = this.ctx.createPanner();
            panner.panningModel = 'HRTF';
            panner.distanceModel = 'inverse';
            panner.refDistance = 8;
            panner.maxDistance = 100;
            panner.setPosition(pan.x, 1, pan.z);
            source.connect(gain);
            gain.connect(panner);
            panner.connect(this.masterGain);
          } else {
            source.connect(gain);
            gain.connect(this.masterGain);
          }
          source.start();
        }).catch(() => {});
      }

      collision(severity = 0.5) {
        if (!this.ctx || !this.enabled) return;
        const strength = THREE.MathUtils.clamp(severity, 0.15, 1);
        this.playOne(strength < 0.38 ? 'crash_light' : strength < 0.72 ? 'crash_medium' : 'crash_heavy',
          0.12 + strength * 0.16);
        const now = this.ctx.currentTime;
        const oscillator = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(130 - strength * 55, now);
        oscillator.frequency.exponentialRampToValueAtTime(52, now + 0.16);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.05 * strength, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        oscillator.connect(gain);
        gain.connect(this.masterGain);
        oscillator.start(now);
        oscillator.stop(now + 0.21);
      }

      scrape(strength = 0) {
        if (!this.scrapeSampleGain) return;
        const now = this.ctx.currentTime;
        this.scrapeSampleGain.gain.setTargetAtTime(THREE.MathUtils.clamp(strength, 0, 1) * 0.11, now, 0.08);
      }

      setCityAmbience(isCity, isNight = false) {
        if (!this.ambientSampleGain) return;
        const now = this.ctx.currentTime;
        this.ambientSampleGain.gain.setTargetAtTime(isCity ? (isNight ? 0.025 : 0.018) : 0, now, 0.3);
      }

      hornAt(dx, dz) {
        const distance = Math.hypot(dx, dz);
        if (distance > 45) return;
        this.playOne('horn', 0.055, { x: dx, z: dz });
      }

      setRadio(mode) {
        this.radioMode = mode;
        if (mode !== 'off' && !this.enabled) {
          this.toggle();
          document.getElementById('icon-audio-off').classList.add('hidden');
          document.getElementById('icon-audio-on').classList.remove('hidden');
        }
        if (!this.ctx || !this.radioGain) return;
        const now = this.ctx.currentTime;
        this.radioGain.gain.setTargetAtTime(mode === 'off' ? 0.0 : 0.085, now, 0.2);
      }

      toggle() {
        this.init();
        if (this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
        this.enabled = !this.enabled;
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0.0, now, 0.15);
        return this.enabled;
      }

      setVolume(value) {
        this.volume = THREE.MathUtils.clamp(value, 0, 1);
        if (!this.ctx || !this.masterGain) return;
        this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0.0, this.ctx.currentTime, 0.12);
      }

      honk(vehicleKey = 'coupe') {
        if (!this.enabled) {
          this.toggle();
          document.getElementById('icon-audio-off').classList.add('hidden');
          document.getElementById('icon-audio-on').classList.remove('hidden');
        }
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        const osc1 = this.ctx.createOscillator();
        const osc2 = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        if (vehicleKey === 'motorcycle') {
          osc1.type = 'square';
          osc2.type = 'triangle';
          osc1.frequency.setValueAtTime(640, now);
          osc2.frequency.setValueAtTime(760, now);
        } else if (vehicleKey === 'rickshaw') {
          osc1.type = 'sawtooth';
          osc2.type = 'square';
          osc1.frequency.setValueAtTime(520, now);
          osc2.frequency.setValueAtTime(650, now);
        } else if (vehicleKey === 'truck') {
          osc1.type = 'sawtooth';
          osc2.type = 'sawtooth';
          osc1.frequency.setValueAtTime(165, now);
          osc2.frequency.setValueAtTime(208, now);
          osc1.frequency.setValueAtTime(247, now + 0.16);
          osc2.frequency.setValueAtTime(311, now + 0.16);
        } else {
          osc1.type = 'triangle';
          osc2.type = 'sawtooth';
          osc1.frequency.setValueAtTime(392, now);
          osc2.frequency.setValueAtTime(494, now);
        }

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.22, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(this.masterGain);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.38);
        osc2.stop(now + 0.38);
      }

      update(speedKmh, throttle, isOffRoad, slipIntensity = 0, vehicleKey = 'coupe', engineRpmNorm = 0.2, isRaining = false, isPursuit = false, scrapeStrength = 0, isCity = false, isNight = false, shiftDelay = 0) {
        if (!this.ctx || !this.enabled) return;
        const now = this.ctx.currentTime;
        const speedNorm = Math.min(speedKmh / 160, 1.3);

        let baseFreq = 44;
        let rpmSpan = 88;
        if (vehicleKey === 'motorcycle') {
          baseFreq = 88;
          rpmSpan = 142;
        } else if (vehicleKey === 'rickshaw') {
          baseFreq = 72;
          rpmSpan = 120;
        } else if (vehicleKey === 'truck') {
          baseFreq = 32;
          rpmSpan = 56;
        } else if (vehicleKey === 'hypercar') {
          baseFreq = 64;
          rpmSpan = 155;
        } else if (vehicleKey === 'ev_supercar') {
          baseFreq = 110;
          rpmSpan = 240;
        }

        const rpmFactor = Math.max(speedNorm * 0.45, engineRpmNorm);
        const freq = baseFreq + rpmFactor * rpmSpan + Math.abs(throttle) * 10;
        this.engineOsc.frequency.setTargetAtTime(freq, now, 0.07);
        this.engineSubOsc.frequency.setTargetAtTime(freq * 0.5, now, 0.07);

        const engineVol = vehicleKey === 'ev_supercar' ? 0.08 : 0.14;
        this.engineGain.gain.setTargetAtTime(engineVol + Math.abs(throttle) * 0.06, now, 0.1);
        this.windGain.gain.setTargetAtTime(0.02 + speedNorm * (isOffRoad ? 0.26 : 0.18), now, 0.1);

        if (this.engineSampleGains.length) {
          const rpm = THREE.MathUtils.clamp(engineRpmNorm, 0, 1);
          const weights = [
            THREE.MathUtils.clamp(1 - rpm * 2.0, 0, 1),
            THREE.MathUtils.clamp(1 - Math.abs(rpm - 0.35) * 3.3, 0, 1),
            THREE.MathUtils.clamp(1 - Math.abs(rpm - 0.68) * 3.3, 0, 1),
            THREE.MathUtils.clamp((rpm - 0.62) * 2.8, 0, 1)
          ];
          let playback = 0.85 + rpm * 0.75;
          if (vehicleKey === 'ev_supercar') playback = 0.55 + rpm * 0.95;
          else if (vehicleKey === 'rickshaw') playback = 1.05 + rpm * 1.12;
          else if (vehicleKey === 'motorcycle') playback = 1.25 + rpm * 1.5;
          else if (vehicleKey === 'truck') playback = 0.72 + rpm * 0.78;
          const shiftDip = shiftDelay > 0 ? 0.35 : 1;
          const throttleBoost = 0.07 + Math.abs(throttle) * 0.08;
          for (let i = 0; i < this.engineSampleGains.length; i++) {
            this.engineSampleGains[i].gain.setTargetAtTime(weights[i] * throttleBoost * shiftDip, now, 0.08);
            this.engineSamples[i].playbackRate.setTargetAtTime(playback, now, 0.08);
          }
          this.engineGain.gain.setTargetAtTime(0.001, now, 0.08);
        }
        if (this.roadSampleGain) {
          this.roadSampleGain.gain.setTargetAtTime(
            0.015 + speedNorm * (isOffRoad ? 0.13 : 0.07),
            now,
            0.12
          );
        }
        this.scrape(scrapeStrength);
        this.setCityAmbience(isCity, isNight);

        if (this.screechGain && this.screechOsc) {
          const activeSlip = !isOffRoad && speedKmh > 30 ? slipIntensity : 0;
          this.screechOsc.frequency.setTargetAtTime(680 + activeSlip * 260, now, 0.06);
          this.screechGain.gain.setTargetAtTime(activeSlip * 0.065, now, 0.06);
        }

        if (this.rainGain) {
          this.rainGain.gain.setTargetAtTime(isRaining ? 0.16 : 0.0, now, 0.25);
        }

        if (this.sirenGain && this.sirenOsc) {
          if (isPursuit) {
            const wail = 640 + Math.sin(now * 6.5) * 210;
            this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.05);
            this.sirenGain.gain.setTargetAtTime(0.045, now, 0.1);
          } else {
            this.sirenGain.gain.setTargetAtTime(0.0, now, 0.15);
          }
        }

        if (this.radioGain && this.radioMode !== 'off') {
          const t = this.ctx.currentTime;
          if (this.radioMode === 'sufi') {
            const notes = [146.83, 164.81, 185.0, 220.0, 246.94, 220.0, 185.0];
            const idx = Math.floor(t * 1.4) % notes.length;
            this.radioOsc1.frequency.setTargetAtTime(notes[idx], now, 0.18);
            this.radioOsc2.frequency.setTargetAtTime(146.83 * 0.5, now, 0.25);
          } else {
            const chords = [174.61, 196.0, 164.81, 146.83];
            const idx = Math.floor(t * 0.65) % chords.length;
            this.radioOsc1.frequency.setTargetAtTime(chords[idx], now, 0.25);
            this.radioOsc2.frequency.setTargetAtTime(chords[idx] * 1.498, now, 0.25);
          }
        }
      }
    }

    const audio = new SoundEngine();

    // =========================================================================
    // 2. ROUTE BIOMES (ORIGINAL LAHORE STREETS + SCENIC ROUTES) & WEATHER
    // =========================================================================
    const BIOMES = {
      lahore_city: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.549,
        lon: 74.343,
        name: 'Lahore: City Road Network',
        lahoreType: 'city',
        roadWidth: 14,
        shoulderWidth: 18,
        roadColor: 0x3a3d44,
        shoulderColor: 0x6b7280,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfacc15,
        groundColor: 0x8d7b62,
        groundAltColor: 0x857359,
        mountainColor: 0x6b5a45,
        snowCapColor: 0xe7e5e4,
        treeTrunk: 0x5a3d25,
        treeFoliage: [0x3f7d2c, 0x2f6b3a, 0x4d7c0f],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: []
      },
      // Real streets: OpenStreetMap data (ODbL) converted by tools/osm/osm-to-map.mjs
      lahore_mallroad: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.563,
        lon: 74.318,
        name: 'Lahore: Real Mall Road',
        lahoreType: 'city',
        cityMap: 'mall-road',
        roadWidth: 14,
        shoulderWidth: 18,
        roadColor: 0x3a3d44,
        shoulderColor: 0x6b7280,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfacc15,
        groundColor: 0x8d7b62,
        groundAltColor: 0x857359,
        mountainColor: 0x6b5a45,
        snowCapColor: 0xe7e5e4,
        treeTrunk: 0x5a3d25,
        treeFoliage: [0x3f7d2c, 0x2f6b3a, 0x4d7c0f],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: []
      },
      // 4 × 4 km of central Lahore, streamed in 1 km tiles (OSM + Overture outlines, assets/maps/lahore-centre/)
      lahore_centre: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.558,
        lon: 74.3296,
        name: 'Lahore: Central Lahore 3D',
        lahoreType: 'city',
        cityMap: 'lahore-centre',
        roadWidth: 14,
        shoulderWidth: 18,
        roadColor: 0x3a3d44,
        shoulderColor: 0x6b7280,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfacc15,
        groundColor: 0x8d7b62,
        groundAltColor: 0x857359,
        mountainColor: 0x6b5a45,
        snowCapColor: 0xe7e5e4,
        treeTrunk: 0x5a3d25,
        treeFoliage: [0x3f7d2c, 0x2f6b3a, 0x4d7c0f],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: []
      },
      // 4 × 4 km of Midtown Manhattan around Times Square (OSM, real heights), 1 km tiles in
      // assets/maps/times-square/; the map file sets right-hand traffic and the billboard district
      nyc_times_square: {
        country: 'USA',
        city: 'New York',
        lat: 40.758,
        lon: -73.9855,
        name: 'New York: Times Square 3D',
        lahoreType: 'city',
        cityMap: 'times-square',
        roadWidth: 14,
        shoulderWidth: 18,
        roadColor: 0x2f3237,
        shoulderColor: 0x8a8d91,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfacc15,
        groundColor: 0x7d7f80,
        groundAltColor: 0x75787a,
        mountainColor: 0x5b6066,
        snowCapColor: 0xe7e5e4,
        treeTrunk: 0x4a3a2a,
        treeFoliage: [0x4f7f35, 0x3f6f2f, 0x5c8a3a],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: []
      },
      lahore_androon: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.582,
        lon: 74.329,
        name: 'Lahore: Androon & Food Street',
        lahoreType: 'androon',
        roadWidth: 8.6,
        shoulderWidth: 10.2,
        roadColor: 0x3f2e26,
        shoulderColor: 0x7c2d12,
        lineColor: 0xfde047,
        edgeLineColor: 0xfdba74,
        groundColor: 0x78350f,
        groundAltColor: 0x92400e,
        mountainColor: 0x9a3412,
        snowCapColor: 0xfef3c7,
        treeTrunk: 0x451a03,
        treeFoliage: [0x15803d, 0x166534, 0xb45309],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: [
          { name: 'Delhi Gate', interval: 420, offset: 0, side: 0, type: 'gate' },
          { name: 'Wazir Khan Chowk', interval: 420, offset: 140, side: 1, type: 'mosque' },
          { name: 'Fort Road Food Street', interval: 420, offset: 280, side: -1, type: 'foodstreet' }
        ]
      },
      lahore_mall: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.565,
        lon: 74.314,
        name: 'Lahore: Mall & Walled City',
        lahoreType: 'mall',
        roadWidth: 13.5,
        shoulderWidth: 16.5,
        roadColor: 0x1e293b,
        shoulderColor: 0x7f1d1d,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfbbf24,
        groundColor: 0x14532d,
        groundAltColor: 0x166534,
        mountainColor: 0x7c2d12,
        snowCapColor: 0xfef3c7,
        treeTrunk: 0x3f2305,
        treeFoliage: [0x15803d, 0x166534, 0x065f46],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: [
          { name: 'Badshahi Mosque', interval: 520, offset: 60, side: -1, type: 'badshahi' },
          { name: 'Shahi Qila (Alamgiri Gate)', interval: 520, offset: 220, side: 1, type: 'fort' },
          { name: 'GPO Lahore & Chauburji', interval: 520, offset: 380, side: -1, type: 'chauburji' }
        ]
      },
      lahore_canal: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.520,
        lon: 74.348,
        name: 'Lahore: Canal Bank Road',
        lahoreType: 'canal',
        roadWidth: 11.2,
        shoulderWidth: 14.0,
        roadColor: 0x1e293b,
        shoulderColor: 0x065f46,
        lineColor: 0xf8fafc,
        edgeLineColor: 0x34d399,
        groundColor: 0x064e3b,
        groundAltColor: 0x047857,
        mountainColor: 0x065f46,
        snowCapColor: 0xa7f3d0,
        treeTrunk: 0x3f2305,
        treeFoliage: [0x10b981, 0x059669, 0x15803d],
        treeType: 'banyan',
        waterEnabled: true,
        defaultWeather: 'clear',
        landmarks: [
          { name: 'Mall Road Underpass', interval: 460, offset: 80, side: 1, type: 'bridge' },
          { name: 'FC College Canal Bridge', interval: 460, offset: 240, side: 1, type: 'bridge' },
          { name: 'Thokar Niaz Baig', interval: 460, offset: 390, side: -1, type: 'gantry' }
        ]
      },
      lahore_mmalam: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.512,
        lon: 74.352,
        name: 'Lahore: MM Alam & Liberty',
        lahoreType: 'mmalam',
        roadWidth: 12.6,
        shoulderWidth: 15.8,
        roadColor: 0x0f172a,
        shoulderColor: 0x334155,
        lineColor: 0xfef08a,
        edgeLineColor: 0x38bdf8,
        groundColor: 0x1e293b,
        groundAltColor: 0x0f172a,
        mountainColor: 0x334155,
        snowCapColor: 0xe2e8f0,
        treeTrunk: 0x334155,
        treeFoliage: [0x0d9488, 0x059669, 0x0284c7],
        treeType: 'palm',
        waterEnabled: false,
        defaultWeather: 'night',
        landmarks: [
          { name: 'Liberty Chowk Roundabout', interval: 440, offset: 90, side: 1, type: 'liberty' },
          { name: 'Hussain Chowk Cafes', interval: 440, offset: 240, side: -1, type: 'plaza' },
          { name: 'Gaddafi Stadium Blvd', interval: 440, offset: 360, side: 1, type: 'stadium' }
        ]
      },
      lahore_ring: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.482,
        lon: 74.405,
        name: 'Lahore: Ring Road L-20',
        lahoreType: 'ring',
        roadWidth: 15.2,
        shoulderWidth: 18.6,
        roadColor: 0x1e293b,
        shoulderColor: 0x475569,
        lineColor: 0xf8fafc,
        edgeLineColor: 0xfacc15,
        groundColor: 0x14532d,
        groundAltColor: 0x1e3a2f,
        mountainColor: 0x334155,
        snowCapColor: 0xcbd5e1,
        treeTrunk: 0x451a03,
        treeFoliage: [0x15803d, 0x16a34a, 0x047857],
        treeType: 'palm',
        waterEnabled: false,
        defaultWeather: 'clear',
        landmarks: [
          { name: 'Allama Iqbal Airport Exit', interval: 560, offset: 110, side: 1, type: 'gantry' },
          { name: 'DHA Phase 5 Interchange', interval: 560, offset: 290, side: -1, type: 'gantry' },
          { name: 'Azadi Chowk Flyover', interval: 560, offset: 450, side: 1, type: 'fort' }
        ]
      },
      lahore_wagah: {
        country: 'Pakistan',
        city: 'Lahore',
        lat: 31.604,
        lon: 74.572,
        name: 'Lahore: Wagah Border Road',
        lahoreType: 'wagah',
        roadWidth: 13.8,
        shoulderWidth: 16.8,
        roadColor: 0x1e293b,
        shoulderColor: 0x15803d,
        lineColor: 0xf8fafc,
        edgeLineColor: 0x34d399,
        groundColor: 0x166534,
        groundAltColor: 0x15803d,
        mountainColor: 0x334155,
        snowCapColor: 0xe2e8f0,
        treeTrunk: 0x451a03,
        treeFoliage: [0x15803d, 0x16a34a, 0x047857],
        treeType: 'banyan',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: [
          { name: 'Jallo Park Canal Crossing', interval: 520, offset: 110, side: 1, type: 'bridge' },
          { name: 'Wagah Parade Stadium', interval: 520, offset: 290, side: -1, type: 'wagah_stadium' },
          { name: 'Bab-e-Azadi Border Gate', interval: 520, offset: 460, side: 0, type: 'wagah_gate' }
        ]
      },
      tokyo_wangan: {
        country: 'Japan',
        city: 'Tokyo',
        lat: 35.632,
        lon: 139.775,
        name: 'Tokyo: Shuto Wangan Expressway',
        lahoreType: 'mmalam',
        roadWidth: 14.2,
        shoulderWidth: 17.4,
        roadColor: 0x090d16,
        shoulderColor: 0x1e293b,
        lineColor: 0xf8fafc,
        edgeLineColor: 0x38bdf8,
        groundColor: 0x0f172a,
        groundAltColor: 0x1e1b4b,
        mountainColor: 0x1e293b,
        snowCapColor: 0xf8fafc,
        treeTrunk: 0x1e293b,
        treeFoliage: [0xec4899, 0xf472b6, 0x0f766e],
        treeType: 'banyan',
        waterEnabled: true,
        defaultWeather: 'night',
        landmarks: [
          { name: 'Rainbow Bridge & Tokyo Bay', interval: 520, offset: 90, side: 1, type: 'bridge' },
          { name: 'Tokyo Tower Neon District', interval: 520, offset: 260, side: -1, type: 'plaza' },
          { name: 'Daikoku PA Highway Meet', interval: 520, offset: 420, side: 1, type: 'gantry' }
        ]
      },
      dubai_szr: {
        country: 'UAE',
        city: 'Dubai',
        lat: 25.197,
        lon: 55.274,
        name: 'Dubai: Sheikh Zayed Road',
        lahoreType: 'ring',
        roadWidth: 16.0,
        shoulderWidth: 19.2,
        roadColor: 0x1e293b,
        shoulderColor: 0xd97706,
        lineColor: 0xfef08a,
        edgeLineColor: 0xf59e0b,
        groundColor: 0xd97706,
        groundAltColor: 0xb45309,
        mountainColor: 0x92400e,
        snowCapColor: 0xfef3c7,
        treeTrunk: 0x451a03,
        treeFoliage: [0x15803d, 0x16a34a, 0x047857],
        treeType: 'palm',
        waterEnabled: false,
        defaultWeather: 'golden',
        landmarks: [
          { name: 'Burj Khalifa Downtown', interval: 560, offset: 110, side: -1, type: 'plaza' },
          { name: 'Museum of the Future Arch', interval: 560, offset: 290, side: 1, type: 'gate' },
          { name: 'Dubai Marina Interchange', interval: 560, offset: 450, side: -1, type: 'gantry' }
        ]
      },
      alpine: {
        country: 'Switzerland',
        city: 'Zermatt',
        lat: 46.020,
        lon: 7.749,
        name: 'Swiss Alps: Matterhorn Pass',
        lahoreType: null,
        roadWidth: 10.4,
        shoulderWidth: 13.4,
        roadColor: 0x1e293b,
        shoulderColor: 0x334155,
        lineColor: 0xf8fafc,
        edgeLineColor: 0x94a3b8,
        groundColor: 0x166534,
        groundAltColor: 0x15803d,
        mountainColor: 0x475569,
        snowCapColor: 0xf8fafc,
        treeTrunk: 0x451a03,
        treeFoliage: [0x14532d, 0x166534, 0x065f46],
        treeType: 'pine',
        waterEnabled: false,
        defaultWeather: 'clear',
        landmarks: [
          { name: 'Glacier Overlook', interval: 500, offset: 150, side: -1, type: 'gantry' }
        ]
      },
      sunset: {
        country: 'USA',
        city: 'Big Sur',
        lat: 36.270,
        lon: -121.808,
        name: 'California: Pacific Coast Hwy',
        lahoreType: null,
        roadWidth: 10.8,
        shoulderWidth: 14.0,
        roadColor: 0x292524,
        shoulderColor: 0x78350f,
        lineColor: 0xfef08a,
        edgeLineColor: 0xfdba74,
        groundColor: 0xb45309,
        groundAltColor: 0xd97706,
        mountainColor: 0x9a3412,
        snowCapColor: 0xfed7aa,
        treeTrunk: 0x451a03,
        treeFoliage: [0x15803d, 0x65a30d, 0xca8a04],
        treeType: 'palm',
        waterEnabled: true,
        defaultWeather: 'golden',
        landmarks: [
          { name: 'Sunset Cliff Point', interval: 500, offset: 180, side: 1, type: 'gantry' }
        ]
      },
      midnight: {
        country: 'South Korea',
        city: 'Seoul',
        lat: 37.566,
        lon: 126.978,
        name: 'Seoul: Han River Midnight Pass',
        lahoreType: null,
        roadWidth: 11.0,
        shoulderWidth: 14.2,
        roadColor: 0x090d16,
        shoulderColor: 0x1e1b4b,
        lineColor: 0x38bdf8,
        edgeLineColor: 0xf43f5e,
        groundColor: 0x0f172a,
        groundAltColor: 0x1e1b4b,
        mountainColor: 0x1e293b,
        snowCapColor: 0x38bdf8,
        treeTrunk: 0x1e293b,
        treeFoliage: [0x0f766e, 0x1d4ed8, 0x4338ca],
        treeType: 'pine',
        waterEnabled: false,
        defaultWeather: 'night',
        landmarks: [
          { name: 'Cyber Ridge Summit', interval: 500, offset: 180, side: -1, type: 'gantry' }
        ]
      }
    };

    const WEATHERS = {
      clear: {
        skyTop: 0x1d4ed8,
        skyBottom: 0x93c5fd,
        fogColor: 0x93c5fd,
        fogDensity: 0.0032,
        sunColor: 0xfffbeb,
        sunIntensity: 1.35,
        hemiSky: 0xbae6fd,
        hemiGround: 0x1e293b,
        hemiIntensity: 0.75,
        headlights: false
      },
      golden: {
        skyTop: 0x4c1d95,
        skyBottom: 0xfb923c,
        fogColor: 0xfdba74,
        fogDensity: 0.0036,
        sunColor: 0xffedd5,
        sunIntensity: 1.45,
        hemiSky: 0xfed7aa,
        hemiGround: 0x451a03,
        hemiIntensity: 0.72,
        headlights: false
      },
      mist: {
        skyTop: 0x475569,
        skyBottom: 0xcbd5e1,
        fogColor: 0xcbd5e1,
        fogDensity: 0.0072,
        sunColor: 0xf1f5f9,
        sunIntensity: 0.85,
        hemiSky: 0xe2e8f0,
        hemiGround: 0x334155,
        hemiIntensity: 0.82,
        headlights: true
      },
      rain: {
        skyTop: 0x0f172a,
        skyBottom: 0x334155,
        fogColor: 0x334155,
        fogDensity: 0.0064,
        sunColor: 0x94a3b8,
        sunIntensity: 0.55,
        hemiSky: 0x64748b,
        hemiGround: 0x0f172a,
        hemiIntensity: 0.65,
        headlights: true
      },
      night: {
        skyTop: 0x020617,
        skyBottom: 0x1e1b4b,
        fogColor: 0x090d16,
        fogDensity: 0.0046,
        sunColor: 0x93c5fd,
        sunIntensity: 0.42,
        hemiSky: 0x312e81,
        hemiGround: 0x020617,
        hemiIntensity: 0.48,
        headlights: true
      }
    };

    const VEHICLES = {
      coupe: {
        name: 'Sport Coupe',
        maxSpeed: 46, // ~165 km/h
        reverseMax: 8,
        accel: 24,
        turnSpeed: 2.15,
        grip: 7.4,
        driftGrip: 2.8,
        mass: 1.0,
        offRoadDrag: 0.95,
        camDist: 7.6,
        camHeight: 3.1,
        hoodY: 1.25,
        hoodZ: -0.55
      },
      hypercar: {
        name: 'V12 Hypercar',
        maxSpeed: 61, // ~220 km/h
        reverseMax: 8,
        accel: 34,
        turnSpeed: 2.35,
        grip: 8.8,
        driftGrip: 3.2,
        mass: 0.95,
        offRoadDrag: 1.25,
        camDist: 7.8,
        camHeight: 2.85,
        hoodY: 1.08,
        hoodZ: -0.65
      },
      bugatti_chiron: {
        name: '2016 Bugatti Chiron',
        maxSpeed: 69, // ~248 km/h
        reverseMax: 8,
        accel: 36,
        turnSpeed: 2.32,
        grip: 9.0,
        driftGrip: 3.1,
        mass: 1.12,
        offRoadDrag: 1.3,
        camDist: 7.9,
        camHeight: 3.0,
        hoodY: 1.12,
        hoodZ: -0.65
      },
      ev_supercar: {
        name: 'EV Supercar',
        maxSpeed: 58, // ~208 km/h
        reverseMax: 8,
        accel: 38,
        turnSpeed: 2.4,
        grip: 9.2,
        driftGrip: 3.4,
        mass: 1.05,
        offRoadDrag: 1.2,
        camDist: 7.7,
        camHeight: 2.9,
        hoodY: 1.12,
        hoodZ: -0.62
      },
      rickshaw: {
        name: 'Lahore Rickshaw',
        maxSpeed: 27, // ~97 km/h
        reverseMax: 8,
        accel: 19,
        turnSpeed: 2.75,
        grip: 6.8,
        driftGrip: 2.5,
        mass: 0.65,
        offRoadDrag: 0.85,
        camDist: 6.8,
        camHeight: 3.0,
        hoodY: 1.45,
        hoodZ: -0.45
      },
      motorcycle: {
        name: 'Commuter Motorcycle',
        maxSpeed: 34,
        reverseMax: 7,
        accel: 22,
        turnSpeed: 2.8,
        grip: 6.6,
        driftGrip: 2.4,
        mass: 0.48,
        offRoadDrag: 1.05,
        camDist: 6.4,
        camHeight: 2.7,
        hoodY: 1.2,
        hoodZ: -0.85
      },
      truck: {
        name: 'Jingle Truck',
        maxSpeed: 34, // ~122 km/h
        reverseMax: 8,
        accel: 15,
        turnSpeed: 1.65,
        grip: 5.8,
        driftGrip: 2.3,
        mass: 1.85,
        offRoadDrag: 0.65,
        camDist: 10.6,
        camHeight: 4.5,
        hoodY: 2.35,
        hoodZ: -1.35
      },
      suv: {
        name: 'Off-Road SUV',
        maxSpeed: 42, // ~151 km/h
        reverseMax: 8,
        accel: 22,
        turnSpeed: 2.0,
        grip: 7.2,
        driftGrip: 2.9,
        mass: 1.35,
        offRoadDrag: 0.35,
        camDist: 8.2,
        camHeight: 3.45,
        hoodY: 1.55,
        hoodZ: -0.6
      }
    };

    function updateGarageSpecs(vehicleKey) {
      const vehicle = VEHICLES[vehicleKey];
      if (!vehicle) return;
      const rating = value => `${Math.round(THREE.MathUtils.clamp(value, 0, 1) * 100)} / 100`;
      document.getElementById('garage-vehicle-name').textContent = vehicle.name;
      document.getElementById('garage-speed').textContent = `${Math.round(vehicle.maxSpeed * 3.6)} km/h`;
      document.getElementById('garage-accel').textContent = rating(vehicle.accel / 40);
      document.getElementById('garage-handling').textContent = rating(vehicle.grip / 10);
      document.getElementById('garage-braking').textContent = rating((34 / Math.sqrt(vehicle.mass)) / 40);
      document.getElementById('garage-weight').textContent = `${vehicle.mass.toFixed(2)}×`;
    }

    // =========================================================================
    // 3. THREE.JS SCENE, LIGHTING, SKY DOME & SHARED MATERIALS
    // =========================================================================
    const canvas = document.getElementById('game-canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0xfdba74, 0.0036);

    const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.3, 620);
    // Performance inspection hook, only with ?debug in the URL
    if (/[?&]debug(?:[=&]|$)/.test(location.search)) window.__mellowDebug = {
      renderer, scene, camera, THREE,
      get state() { return state; },
      get cityNav() { return cityNav; },
      get cityTraffic() { return cityTraffic; },
      get realWorld() { return realWorld; },
      get cityMissions() { return cityMissions; },
      get cityWorld() { return cityWorld; },
      get cityPhysics() { return cityPhysics; },
      get audio() { return audio; },
      get renderFx() { return renderFx; },
      applyWeather: k => applyWeather(k),
      registerImpact: v => registerVehicleImpact(v)
    };

    const hemiLight = new THREE.HemisphereLight(0xfed7aa, 0x451a03, 0.75);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffedd5, 1.4);
    sunLight.position.set(45, 75, -50);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 220;
    const d = 55;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Gradient Sky Dome
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 16;
    skyCanvas.height = 256;
    const skyCtx = skyCanvas.getContext('2d');
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false, fog: false });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(480, 24, 16), skyMat);
    scene.add(skyDome);

    // Physical sky, image-based lighting, tone mapping, shadows and post-processing
    // (src/render-pipeline.js). The gradient dome above is only a fallback.
    const renderFx = window.MellowRender
      ? window.MellowRender.create({ renderer, scene, camera, sunLight, hemiLight })
      : null;
    if (renderFx) skyDome.visible = false;

    function updateSkyGradient(topHex, bottomHex) {
      const topColor = new THREE.Color(topHex);
      const botColor = new THREE.Color(bottomHex);
      const grad = skyCtx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, '#' + topColor.getHexString());
      grad.addColorStop(0.65, '#' + botColor.getHexString());
      grad.addColorStop(1, '#' + botColor.getHexString());
      skyCtx.fillStyle = grad;
      skyCtx.fillRect(0, 0, 16, 256);
      skyTex.needsUpdate = true;
    }

    // Shared World Materials
    const asphaltCanvas = document.createElement('canvas');
    asphaltCanvas.width = 512;
    asphaltCanvas.height = 512;
    const asphaltCtx = asphaltCanvas.getContext('2d');
    const asphaltImage = asphaltCtx.createImageData(512, 512);
    for (let i = 0; i < asphaltImage.data.length; i += 4) {
      const grain = Math.random() * 22;
      const tone = 222 - grain;
      asphaltImage.data[i] = tone;
      asphaltImage.data[i + 1] = tone;
      asphaltImage.data[i + 2] = tone;
      asphaltImage.data[i + 3] = 255;
    }
    asphaltCtx.putImageData(asphaltImage, 0, 0);
    asphaltCtx.globalAlpha = 0.24;
    for (let i = 0; i < 16; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      asphaltCtx.fillStyle = i % 2 ? '#f0f0f0' : '#414141';
      asphaltCtx.fillRect(x, y, 35 + Math.random() * 85, 10 + Math.random() * 18);
    }
    asphaltCtx.globalAlpha = 0.3;
    asphaltCtx.strokeStyle = '#363636';
    asphaltCtx.lineWidth = 1.5;
    for (let i = 0; i < 11; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      asphaltCtx.beginPath();
      asphaltCtx.moveTo(x, y);
      asphaltCtx.lineTo(x + (Math.random() - 0.5) * 28, y + 14 + Math.random() * 38);
      asphaltCtx.lineTo(x + (Math.random() - 0.5) * 44, y + 32 + Math.random() * 60);
      asphaltCtx.stroke();
    }
    const asphaltTexture = new THREE.CanvasTexture(asphaltCanvas);
    asphaltTexture.wrapS = THREE.RepeatWrapping;
    asphaltTexture.wrapT = THREE.RepeatWrapping;
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x3f2e26,
      map: asphaltTexture,
      roughness: 0.88,
      metalness: 0.03
    });
    const crosswalkMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.78,
      transparent: true,
      opacity: 0.86
    });
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.92 });
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const edgeLineMat = new THREE.MeshBasicMaterial({ color: 0xfdba74 });
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.95, flatShading: true });
    const groundAltMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.95, flatShading: true });
    const mountainMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.9, flatShading: true });
    const snowCapMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9 });
    const foliageMats = [
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.85, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85, flatShading: true })
    ];
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0d9488,
      roughness: 0.2,
      metalness: 0.55,
      transparent: true,
      opacity: 0.88
    });

    // Drift Tire Smoke & Skid Mark Pools
    const smokeParticles = [];
    const smokeGeo = new THREE.SphereGeometry(0.28, 7, 6);
    for (let i = 0; i < 42; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(smokeGeo, m);
      mesh.visible = false;
      scene.add(mesh);
      smokeParticles.push({ mesh, mat: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.65 });
    }
    let smokeIdx = 0;

    function spawnDriftSmoke(x, y, z) {
      const p = smokeParticles[smokeIdx];
      smokeIdx = (smokeIdx + 1) % smokeParticles.length;
      p.mesh.position.set(x + (Math.random() - 0.5) * 0.25, y + 0.18, z + (Math.random() - 0.5) * 0.25);
      p.mesh.scale.setScalar(0.65);
      p.vx = (Math.random() - 0.5) * 1.4;
      p.vy = 0.8 + Math.random() * 0.9;
      p.vz = (Math.random() - 0.5) * 1.4;
      p.life = p.maxLife;
      p.mat.opacity = 0.48;
      p.mesh.visible = true;
    }

    const skidMarks = [];
    const skidGeo = new THREE.PlaneGeometry(0.24, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({ color: 0x090d16, transparent: true, opacity: 0.45, depthWrite: false });
    for (let i = 0; i < 110; i++) {
      const mesh = new THREE.Mesh(skidGeo, skidMat);
      mesh.visible = false;
      scene.add(mesh);
      skidMarks.push(mesh);
    }
    let skidIdx = 0;

    function spawnSkidMark(x, y, z, yaw) {
      const m = skidMarks[skidIdx];
      skidIdx = (skidIdx + 1) % skidMarks.length;
      m.position.set(x, y + 0.045, z);
      m.rotation.y = yaw;
      m.visible = true;
    }

    // Monsoon 3D Raindrop Particle System
    const rainCount = 450;
    const rainPositions = new Float32Array(rainCount * 6);
    for (let i = 0; i < rainCount; i++) {
      const offset = i * 6;
      rainPositions[offset] = (Math.random() - 0.5) * 65;
      rainPositions[offset + 1] = Math.random() * 28;
      rainPositions[offset + 2] = (Math.random() - 0.5) * 65;
      rainPositions[offset + 3] = rainPositions[offset] - 0.12;
      rainPositions[offset + 4] = rainPositions[offset + 1] + 0.8;
      rainPositions[offset + 5] = rainPositions[offset + 2];
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.56
    });
    const rainSystem = new THREE.LineSegments(rainGeo, rainMat);
    rainSystem.visible = false;
    scene.add(rainSystem);

    function updateRainParticles(dt) {
      const isRain = currentWeatherKey === 'rain';
      rainSystem.visible = isRain;
      rainSystem.position.set(state.x, 0, state.z);
      if (!isRain) return;
      const pos = rainGeo.attributes.position.array;
      for (let i = 0; i < rainCount; i++) {
        const offset = i * 6;
        pos[offset + 1] -= 36 * dt;
        pos[offset + 4] -= 36 * dt;
        pos[offset] -= 4 * dt;
        pos[offset + 3] -= 4 * dt;
        if (pos[offset + 1] < 0) {
          const x = (Math.random() - 0.5) * 65;
          const y = state.y + 24 + Math.random() * 8;
          const z = (Math.random() - 0.5) * 65;
          pos[offset] = x;
          pos[offset + 1] = y;
          pos[offset + 2] = z;
          pos[offset + 3] = x - 0.12;
          pos[offset + 4] = y + 0.8;
          pos[offset + 5] = z;
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // =========================================================================
    // 4. SETTINGS, CUSTOM PAINT, UNDERGLOW, EXHAUST FLAMES & VEHICLES
    // =========================================================================
    let currentBiomeKey = 'lahore_androon';
    let currentWeatherKey = 'golden';
    let currentVehicleKey = 'coupe';

    const settings = {
      freeDrive: false,
      trafficEnabled: true,
      trafficDensity: 0.65,
      pedestrianDensity: 'medium',
      exhaustFlames: true,
      collisionsEnabled: true,
      timeTrialEnabled: false,
      policePursuitEnabled: true,
      realisticDriving: true,
      photoMode: false,
      headlightMode: 'auto',
      indicatorMode: 'off',
      customPaint: 'default',
      underglowColor: 'none'
    };

    // Real-world longitudinal performance (m/s²) used by "Realistic driving":
    // acc = full-throttle launch, brake = tyre braking limit (about 1 g on dry asphalt; the game
    // brakes at 1.25x with S and 1.5x with Space so stops feel crisp), lat = cornering grip limit.
    const REALISTIC_LONG = {
      coupe: { acc: 6.0, brake: 9.8, lat: 9.3 },          // 0–100 km/h ≈ 5.5 s
      hypercar: { acc: 12.5, brake: 11.0, lat: 11.0 },     // 0–100 ≈ 2.6 s
      bugatti_chiron: { acc: 13.5, brake: 11.5, lat: 11.5 },
      ev_supercar: { acc: 13.0, brake: 10.5, lat: 10.5 },
      rickshaw: { acc: 1.6, brake: 5.5, lat: 4.5 },        // 0–50 km/h ≈ 10 s; three wheels tip early
      motorcycle: { acc: 6.5, brake: 8.0, lat: 9.0 },
      truck: { acc: 1.5, brake: 6.0, lat: 5.5 },
      suv: { acc: 4.0, brake: 8.8, lat: 7.5 }              // 0–100 ≈ 8 s
    };

    const carGroup = new THREE.Group();
    const carBodyGroup = new THREE.Group();
    carGroup.add(carBodyGroup);
    scene.add(carGroup);

    // Interactive Driver Cockpit Interior (Visible in Cockpit Cam)
    const cockpitGroup = new THREE.Group();
    const dashBoardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.48, 0.32, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.65 })
    );
    dashBoardMesh.position.set(0, -0.34, -0.58);
    const rpmGaugeMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
    const rpmGaugeBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.04), rpmGaugeMat);
    rpmGaugeBar.position.set(-0.34, -0.17, -0.35);

    const steeringWheelGroup = new THREE.Group();
    steeringWheelGroup.position.set(-0.34, -0.22, -0.32);
    steeringWheelGroup.rotation.x = -0.35;
    const wheelRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.024, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 })
    );
    const wheelSpoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.035, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 })
    );
    steeringWheelGroup.add(wheelRim, wheelSpoke);

    const wiperLeft = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.018, 0.02),
      new THREE.MeshBasicMaterial({ color: 0x0f172a })
    );
    wiperLeft.position.set(-0.28, -0.15, -0.78);
    const wiperRight = wiperLeft.clone();
    wiperRight.position.x = 0.28;

    cockpitGroup.add(dashBoardMesh, rpmGaugeBar, steeringWheelGroup, wiperLeft, wiperRight);
    cockpitGroup.visible = false;
    carGroup.add(cockpitGroup);

    const headLightMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const tailLightMat = new THREE.MeshBasicMaterial({ color: 0x881337 });
    const reverseLightMat = new THREE.MeshBasicMaterial({ color: 0x313944 });
    const turnSignalMats = {
      left: new THREE.MeshBasicMaterial({ color: 0x49310a }),
      right: new THREE.MeshBasicMaterial({ color: 0x49310a })
    };

    // Physically based lights: intensity in candela, inverse-square falloff
    const headSpotL = new THREE.SpotLight(0xfef9c3, 0, 90, Math.PI / 5, 0.45, 2);
    const headSpotR = new THREE.SpotLight(0xfef9c3, 0, 90, Math.PI / 5, 0.45, 2);
    headSpotL.target.position.set(-1.5, 0, -25);
    headSpotR.target.position.set(1.5, 0, -25);
    carGroup.add(headSpotL, headSpotR, headSpotL.target, headSpotR.target);

    let wheels = [];
    let exhaustFlames = [];
    let cabinMeshes = [];
    let turnSignalLights = [];
    let reverseLightMaterials = [];
    let underglowMesh = null;
    let underglowLight = null;
    let backfireTimer = 0;
    let customGlbUrl = null;
    let customGlbYawOffset = 0;
    let trafficModels = null;
    let pendingTrafficModelEntries = null;   // traffic GLBs load after the first streets render
    let cityMaterials = null;    // photographic city textures (src/city-materials.js)
    let vehicleRig = null;       // real GLB model rig (src/vehicle-models.js), null while the box model shows
    let vehicleModelsDeferred = true;  // first-load: keep the ~1.7 MB car GLB off the boot critical path
    let vehicleBuildId = 0;

    const gltfLoader = typeof THREE.GLTFLoader === 'function' ? new THREE.GLTFLoader() : null;
    // Model files are meshopt-compressed (see tools/ and README): the loader needs the decoder
    if (gltfLoader && THREE.MeshoptDecoder) gltfLoader.setMeshoptDecoder(THREE.MeshoptDecoder);

    function addVehicleSignalLights() {
      turnSignalLights = [];
      reverseLightMaterials = [];

      const bodySize = currentVehicleKey === 'truck'
        ? { width: 2.3, front: -2.9, rear: 3.35, y: 0.78 }
        : currentVehicleKey === 'rickshaw'
          ? { width: 1.35, front: -1.5, rear: 1.65, y: 0.72 }
          : currentVehicleKey === 'motorcycle'
            ? { width: 0.72, front: -1.22, rear: 1.12, y: 0.92 }
          : currentVehicleKey === 'suv'
            ? { width: 1.75, front: -2.25, rear: 2.25, y: 0.8 }
            : { width: 1.75, front: -2.12, rear: 2.12, y: 0.68 };

      [-1, 1].forEach(side => {
        [
          { z: bodySize.front, front: true },
          { z: bodySize.rear, front: false }
        ].forEach(position => {
          const material = side < 0 ? turnSignalMats.left : turnSignalMats.right;
          const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, 0.045), material);
          lamp.position.set(side * bodySize.width * 0.48, bodySize.y, position.z);
          carBodyGroup.add(lamp);
          turnSignalLights.push({ mesh: lamp, material, side });
        });

        const reverseLamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.075, 0.04), reverseLightMat);
        reverseLamp.position.set(side * bodySize.width * 0.27, bodySize.y, bodySize.rear);
        carBodyGroup.add(reverseLamp);
        reverseLightMaterials.push(reverseLightMat);
      });
    }

    function loadRealGLBVehicle(url, labelName = 'Custom 3D Model', yawOffset = 0) {
      if (!gltfLoader) {
        showEventToast('GLTFLoader unavailable in this browser', 'bg-rose-500');
        return;
      }
      const statusEl = document.getElementById('glb-status');
      if (statusEl) statusEl.textContent = 'LOADING...';
      showEventToast(`Loading 3D Model: ${labelName}...`, 'bg-sky-400');

      gltfLoader.load(
        url,
        (gltf) => {
          customGlbUrl = url;
          customGlbYawOffset = yawOffset;
          vehicleRig = null;
          vehicleBuildId++;

          while (carBodyGroup.children.length > 0) {
            carBodyGroup.remove(carBodyGroup.children[0]);
          }
          wheels = [];
          exhaustFlames = [];
          cabinMeshes = [];

          const model = gltf.scene;
          // Auto-normalize scale & center to match road lane proportions (~4.3m length)
          const box = new THREE.Box3().setFromObject(model);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const maxHoriz = Math.max(size.x, size.z, 0.001);
          const targetLength = 4.35;
          const scale = targetLength / maxHoriz;
          model.scale.setScalar(scale);

          // Re-measure after scaling and align wheels to ground (y = 0) and nose toward -Z
          const scaledBox = new THREE.Box3().setFromObject(model);
          const scaledCenter = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);

          model.position.x -= scaledCenter.x;
          model.position.z -= scaledCenter.z;
          model.position.y -= scaledBox.min.y;

          const holder = new THREE.Group();
          holder.add(model);
          // Most GLTF vehicles face +Z or +X; align nose toward -Z
          holder.rotation.y = yawOffset !== 0 ? yawOffset : (size.x > size.z ? Math.PI / 2 : Math.PI);

          model.traverse((node) => {
            if (node.isMesh) {
              node.castShadow = true;
              node.receiveShadow = true;
            }
          });

          carBodyGroup.add(holder);
          addVehicleSignalLights();

          // Attach headlights & exhaust flame cones to imported 3D model
          headSpotL.position.set(-0.68, 0.65, -2.15);
          headSpotR.position.set(0.68, 0.65, -2.15);

          [-0.42, 0.42].forEach(ex => {
            const flameGroup = new THREE.Group();
            flameGroup.position.set(ex, 0.42, 2.22);
            const outerGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
            outerGeo.rotateX(Math.PI / 2);
            outerGeo.translate(0, 0, 0.48);
            const outerMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.88 });
            const innerGeo = new THREE.ConeGeometry(0.055, 0.62, 8);
            innerGeo.rotateX(Math.PI / 2);
            innerGeo.translate(0, 0, 0.31);
            const innerMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.95 });
            flameGroup.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));
            flameGroup.visible = false;
            carBodyGroup.add(flameGroup);
            exhaustFlames.push({ group: flameGroup, outerMat, innerMat, isElectric: false });
          });

          if (settings.underglowColor !== 'none') {
            const glowHex = parseInt(settings.underglowColor.replace('#', ''), 16);
            const glowGeo = new THREE.PlaneGeometry(1.95, 4.1);
            glowGeo.rotateX(-Math.PI / 2);
            const glowMat = new THREE.MeshBasicMaterial({
              color: glowHex,
              transparent: true,
              opacity: 0.55
            });
            underglowMesh = new THREE.Mesh(glowGeo, glowMat);
            underglowMesh.position.set(0, 0.06, 0);
            underglowLight = new THREE.PointLight(glowHex, 4, 7.5, 2);
            underglowLight.position.set(0, 0.35, 0);
            carBodyGroup.add(underglowMesh, underglowLight);
          }

          if (statusEl) statusEl.textContent = '3D GLB ACTIVE';
          showEventToast(`3D Model Loaded: ${labelName}!`, 'bg-emerald-400');
        },
        undefined,
        (err) => {
          console.error('GLB Load Error:', err);
          if (statusEl) statusEl.textContent = 'LOAD ERROR';
          showEventToast('Could not load .GLB (check CORS or file format)', 'bg-rose-500');
        }
      );
    }

    function buildPlayerVehicle(vehicleKey) {
      currentVehicleKey = vehicleKey;
      customGlbUrl = null;
      vehicleRig = null;
      const buildId = ++vehicleBuildId;
      const glbStatus = document.getElementById('glb-status');
      if (glbStatus) glbStatus.textContent = 'READY';
      while (carBodyGroup.children.length > 0) {
        carBodyGroup.remove(carBodyGroup.children[0]);
      }
      wheels = [];
      exhaustFlames = [];
      cabinMeshes = [];
      turnSignalLights = [];
      reverseLightMaterials = [];
      underglowMesh = null;
      underglowLight = null;

      const customPaintHex = settings.customPaint === 'default'
        ? null
        : parseInt(settings.customPaint.replace('#', ''), 16);

      const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.85 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.25 });

      const addWheelPair = (xOff, yOff, zOff, radius, width) => {
        [-xOff, xOff].forEach(wx => {
          const wPivot = new THREE.Group();
          wPivot.position.set(wx, yOff, zOff);
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), tireMat);
          tire.rotation.z = Math.PI / 2;
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 12), rimMat);
          rim.rotation.z = Math.PI / 2;
          wPivot.add(tire, rim);
          carBodyGroup.add(wPivot);
          wheels.push(wPivot);
        });
      };

      const addSingleWheel = (yOff, zOff, radius, width) => {
        const wPivot = new THREE.Group();
        wPivot.position.set(0, yOff, zOff);
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 18), tireMat);
        tire.rotation.z = Math.PI / 2;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.6, radius * 0.6, width + 0.02, 12), rimMat);
        rim.rotation.z = Math.PI / 2;
        wPivot.add(tire, rim);
        carBodyGroup.add(wPivot);
        wheels.push(wPivot);
      };

      const addExhaustFlame = (x, y, z, scale, isElectric) => {
        const flameGroup = new THREE.Group();
        flameGroup.position.set(x, y, z);
        const outerGeo = new THREE.ConeGeometry(0.11 * scale, 0.95 * scale, 10);
        outerGeo.rotateX(Math.PI / 2);
        outerGeo.translate(0, 0, 0.48 * scale);
        const outerMat = new THREE.MeshBasicMaterial({
          color: isElectric ? 0x06b6d4 : 0xf97316,
          transparent: true,
          opacity: 0.88
        });
        const innerGeo = new THREE.ConeGeometry(0.055 * scale, 0.62 * scale, 8);
        innerGeo.rotateX(Math.PI / 2);
        innerGeo.translate(0, 0, 0.31 * scale);
        const innerMat = new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.95
        });
        const outerCone = new THREE.Mesh(outerGeo, outerMat);
        const innerCone = new THREE.Mesh(innerGeo, innerMat);
        flameGroup.add(outerCone, innerCone);
        flameGroup.visible = false;
        carBodyGroup.add(flameGroup);
        exhaustFlames.push({ group: flameGroup, outerMat, innerMat, isElectric });
      };

      if (vehicleKey === 'bugatti_chiron') {
        loadRealGLBVehicle('./2016_bugatti_chiron.glb', '2016 Bugatti Chiron', 0);

      } else if (vehicleKey === 'hypercar') {
        // Mid-Engine V12 Hypercar
        const rossoMat = new THREE.MeshStandardMaterial({ color: customPaintHex || 0xdc2626, metalness: 0.65, roughness: 0.18 });
        const carbonMat = new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.4, roughness: 0.45 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.1 });
        const exhaustGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

        const nose = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.44, 4.45), rossoMat);
        nose.position.set(0, 0.48, 0);
        nose.castShadow = true;

        const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.08, 4.65), carbonMat);
        splitter.position.set(0, 0.25, -0.02);

        const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.46, 2.05), glassMat);
        cockpit.position.set(0, 0.86, -0.15);
        cabinMeshes.push(cockpit);

        const engineCover = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.26, 1.35), carbonMat);
        engineCover.position.set(0, 0.78, 1.38);

        const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.07, 0.34), carbonMat);
        wingBlade.position.set(0, 1.15, 2.08);
        [-0.55, 0.55].forEach(sx => {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.22), carbonMat);
          strut.position.set(sx, 0.92, 2.05);
          carBodyGroup.add(strut);
        });

        [-0.36, -0.14, 0.14, 0.36].forEach(ex => {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.22, 10), exhaustGlowMat);
          pipe.rotation.x = Math.PI / 2;
          pipe.position.set(ex, 0.44, 2.28);
          carBodyGroup.add(pipe);
          addExhaustFlame(ex, 0.44, 2.36, 1.0, false);
        });

        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.12), headLightMat);
        hlL.position.set(-0.68, 0.56, -2.23);
        const hlR = hlL.clone();
        hlR.position.x = 0.68;

        const tlStrip = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.1, 0.08), tailLightMat);
        tlStrip.position.set(0, 0.62, 2.24);

        carBodyGroup.add(nose, splitter, cockpit, engineCover, wingBlade, hlL, hlR, tlStrip);
        addWheelPair(0.95, 0.42, -1.36, 0.42, 0.34);
        addWheelPair(0.98, 0.44, 1.36, 0.44, 0.38);
        headSpotL.position.set(-0.68, 0.56, -2.25);
        headSpotR.position.set(0.68, 0.56, -2.25);

      } else if (vehicleKey === 'ev_supercar') {
        // Futuristic Electric Hyper-GT
        const stealthMat = new THREE.MeshStandardMaterial({ color: customPaintHex || 0x0f172a, metalness: 0.75, roughness: 0.2 });
        const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x020617, metalness: 0.9, roughness: 0.08 });

        const body = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.48, 4.48), stealthMat);
        body.position.set(0, 0.5, 0);
        body.castShadow = true;

        const aeroRoof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.48, 2.25), glassMat);
        aeroRoof.position.set(0, 0.9, -0.05);
        cabinMeshes.push(aeroRoof);

        const dorsalFin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 1.25), stealthMat);
        dorsalFin.position.set(0, 1.15, 1.35);
        const finNeon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 1.26), cyanGlowMat);
        finNeon.position.set(0, 1.33, 1.35);

        const activeWing = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.07, 0.32), stealthMat);
        activeWing.position.set(0, 0.88, 2.12);
        const wingTrim = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.03, 0.34), cyanGlowMat);
        wingTrim.position.set(0, 0.91, 2.12);

        [-0.99, 0.99].forEach(sx => {
          const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 3.6), cyanGlowMat);
          skirt.position.set(sx, 0.28, 0);
          carBodyGroup.add(skirt);
        });

        const frontDrL = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.08, 0.08), cyanGlowMat);
        frontDrL.position.set(0, 0.56, -2.25);

        const rearBlade = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.1, 0.08), tailLightMat);
        rearBlade.position.set(0, 0.66, 2.26);

        [-0.52, 0.52].forEach(ex => {
          addExhaustFlame(ex, 0.42, 2.28, 1.15, true);
        });

        carBodyGroup.add(body, aeroRoof, dorsalFin, finNeon, activeWing, wingTrim, frontDrL, rearBlade);
        addWheelPair(0.96, 0.43, -1.38, 0.43, 0.34);
        addWheelPair(0.98, 0.44, 1.38, 0.44, 0.36);
        headSpotL.position.set(-0.7, 0.58, -2.25);
        headSpotR.position.set(0.7, 0.58, -2.25);

      } else if (vehicleKey === 'rickshaw') {
        // Iconic Green & Yellow Lahore Auto-Rickshaw (Qingqi)
        const greenMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.45 });
        const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
        const canopyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

        const lowerTub = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.56, 2.85), greenMat);
        lowerTub.position.set(0, 0.56, 0.15);
        lowerTub.castShadow = true;

        const frontShield = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.85, 0.55), yellowMat);
        frontShield.position.set(0, 0.72, -1.25);

        const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.82, 2.55), canopyMat);
        canopy.position.set(0, 1.24, 0.25);

        const roofCrown = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 2.45), yellowMat);
        roofCrown.position.set(0, 1.68, 0.25);
        cabinMeshes.push(canopy, roofCrown);

        const hlCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), headLightMat);
        hlCenter.rotation.x = Math.PI / 2;
        hlCenter.position.set(0, 0.78, -1.54);

        const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.08), tailLightMat);
        tlL.position.set(-0.52, 0.62, 1.59);
        const tlR = tlL.clone();
        tlR.position.x = 0.52;

        carBodyGroup.add(lowerTub, frontShield, canopy, roofCrown, hlCenter, tlL, tlR);
        addWheelPair(0.01, 0.34, -1.32, 0.34, 0.24);
        addWheelPair(0.76, 0.34, 1.05, 0.34, 0.26);
        headSpotL.position.set(-0.2, 0.8, -1.55);
        headSpotR.position.set(0.2, 0.8, -1.55);

      } else if (vehicleKey === 'truck') {
        // Decorated Pakistani Bedford Jingle Truck
        const cabMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 });
        const cargoMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45 });
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.65, roughness: 0.25 });
        const emeraldMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.4 });

        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.75, 1.95), cabMat);
        cab.position.set(0, 1.45, -1.85);
        cab.castShadow = true;

        const tajCrown = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.95, 6), goldMat);
        tajCrown.position.set(0, 2.75, -1.85);
        cabinMeshes.push(cab, tajCrown);

        const cargoBox = new THREE.Mesh(new THREE.BoxGeometry(2.38, 2.15, 4.15), cargoMat);
        cargoBox.position.set(0, 1.65, 1.25);
        cargoBox.castShadow = true;

        const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.42, 4.18), emeraldMat);
        sideStripe.position.set(0, 1.65, 1.25);

        const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.2, 4.18), goldMat);
        goldTrim.position.set(0, 2.65, 1.25);

        const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.32, 0.25), goldMat);
        bumper.position.set(0, 0.55, -2.85);

        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.1), headLightMat);
        hlL.position.set(-0.82, 0.95, -2.84);
        const hlR = hlL.clone();
        hlR.position.x = 0.82;

        const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.1), tailLightMat);
        tlL.position.set(-0.85, 0.72, 3.34);
        const tlR = tlL.clone();
        tlR.position.x = 0.85;

        carBodyGroup.add(cab, tajCrown, cargoBox, sideStripe, goldTrim, bumper, hlL, hlR, tlL, tlR);
        addWheelPair(1.08, 0.54, -1.95, 0.54, 0.36);
        addWheelPair(1.08, 0.54, 1.15, 0.54, 0.38);
        addWheelPair(1.08, 0.54, 2.35, 0.54, 0.38);
        headSpotL.position.set(-0.82, 0.95, -2.85);
        headSpotR.position.set(0.82, 0.95, -2.85);

      } else if (vehicleKey === 'motorcycle') {
        const bikePaint = new THREE.MeshStandardMaterial({ color: customPaintHex || 0xdc2626, metalness: 0.38, roughness: 0.32 });
        const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.3 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x172b3b, metalness: 0.45, roughness: 0.28 });
        addSingleWheel(0.34, -1.02, 0.34, 0.14);
        addSingleWheel(0.34, 0.98, 0.34, 0.14);

        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 1.28), frameMat);
        frame.position.set(0, 0.7, 0.02);
        const tank = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), bikePaint);
        tank.scale.set(0.8, 0.68, 1.25);
        tank.position.set(0, 0.98, -0.22);
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.78), tireMat);
        seat.position.set(0, 0.93, 0.46);
        const rearCowl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.45), bikePaint);
        rearCowl.position.set(0, 0.84, 0.86);
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.11), frameMat);
        fork.position.set(0, 0.7, -0.72);
        fork.rotation.x = -0.2;
        const handlebar = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.055, 0.08), frameMat);
        handlebar.position.set(0, 1.16, -0.68);
        const headlamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), headLightMat);
        headlamp.scale.set(1.25, 0.82, 0.6);
        headlamp.position.set(0, 1.0, -0.83);
        const tailLamp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.06), tailLightMat);
        tailLamp.position.set(0, 0.92, 1.13);
        const frontMudguard = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.48), bikePaint);
        frontMudguard.position.set(0, 0.58, -1.02);
        const rearMudguard = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.52), bikePaint);
        rearMudguard.position.set(0, 0.58, 0.98);
        carBodyGroup.add(frame, tank, seat, rearCowl, fork, handlebar, headlamp, tailLamp, frontMudguard, rearMudguard);
        cabinMeshes.push(tank);
        headSpotL.position.set(-0.08, 1.0, -0.9);
        headSpotR.position.set(0.08, 1.0, -0.9);

      } else if (vehicleKey === 'suv') {
        // Off-Road SUV
        const suvMat = new THREE.MeshStandardMaterial({ color: customPaintHex || 0x1e293b, metalness: 0.5, roughness: 0.25 });
        const trimMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.8, roughness: 0.15 });

        const body = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.74, 4.45), suvMat);
        body.position.set(0, 0.74, 0);
        body.castShadow = true;

        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.66, 2.85), glassMat);
        cabin.position.set(0, 1.4, 0.2);

        const roofRack = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.1, 2.55), trimMat);
        roofRack.position.set(0, 1.76, 0.2);
        cabinMeshes.push(cabin, roofRack);

        const bullBar = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.36, 0.22), trimMat);
        bullBar.position.set(0, 0.68, -2.26);

        const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.26, 14), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
        spareTire.rotation.x = Math.PI / 2;
        spareTire.position.set(0, 0.95, 2.28);

        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.1), headLightMat);
        hlL.position.set(-0.74, 0.86, -2.24);
        const hlR = hlL.clone();
        hlR.position.x = 0.74;

        const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.1), tailLightMat);
        tlL.position.set(-0.76, 0.88, 2.24);
        const tlR = tlL.clone();
        tlR.position.x = 0.76;

        carBodyGroup.add(body, cabin, roofRack, bullBar, spareTire, hlL, hlR, tlL, tlR);
        addWheelPair(0.98, 0.48, -1.42, 0.48, 0.34);
        addWheelPair(0.98, 0.48, 1.42, 0.48, 0.34);
        headSpotL.position.set(-0.74, 0.86, -2.25);
        headSpotR.position.set(0.74, 0.86, -2.25);

      } else {
        // Default Sport Coupe
        const paintMat = new THREE.MeshStandardMaterial({ color: customPaintHex || 0xf8fafc, metalness: 0.45, roughness: 0.25 });
        const cabinMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.15 });

        const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.56, 4.18), paintMat);
        chassis.position.y = 0.56;
        chassis.castShadow = true;

        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.48, 2.15), cabinMat);
        cabin.position.set(0, 1.04, 0.12);
        cabin.castShadow = true;
        cabinMeshes.push(cabin);

        const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.07, 0.24), paintMat);
        spoiler.position.set(0, 0.92, 1.94);

        const hlL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.13, 0.08), headLightMat);
        hlL.position.set(-0.66, 0.64, -2.1);
        const hlR = hlL.clone();
        hlR.position.x = 0.66;

        const tlL = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, 0.08), tailLightMat);
        tlL.position.set(-0.64, 0.66, 2.1);
        const tlR = tlL.clone();
        tlR.position.x = 0.64;

        carBodyGroup.add(chassis, cabin, spoiler, hlL, hlR, tlL, tlR);
        addWheelPair(0.92, 0.4, -1.28, 0.4, 0.3);
        addWheelPair(0.92, 0.4, 1.28, 0.4, 0.3);
        headSpotL.position.set(-0.66, 0.68, -2.1);
        headSpotR.position.set(0.66, 0.68, -2.1);
      }

      addVehicleSignalLights();

      if (settings.underglowColor !== 'none') {
        const glowHex = parseInt(settings.underglowColor.replace('#', ''), 16);
        const glowGeo = new THREE.PlaneGeometry(1.95, 4.1);
        glowGeo.rotateX(-Math.PI / 2);
        const glowMat = new THREE.MeshBasicMaterial({
          color: glowHex,
          transparent: true,
          opacity: 0.55
        });
        underglowMesh = new THREE.Mesh(glowGeo, glowMat);
        underglowMesh.position.set(0, 0.06, 0);
        underglowLight = new THREE.PointLight(glowHex, 4, 7.5, 2);
        underglowLight.position.set(0, 0.35, 0);
        carBodyGroup.add(underglowMesh, underglowLight);
      }

      document.querySelectorAll('.vehicle-btn').forEach(btn => {
        const selected = btn.dataset.vehicle === vehicleKey;
        btn.classList.toggle('active', selected);
        btn.setAttribute('aria-pressed', String(selected));
      });
      updateGarageSpecs(vehicleKey);

      // Swap in the real 3D model once it has loaded (the box model stays as the fallback)
      loadRealVehicleModel(vehicleKey, customPaintHex, buildId);
    }

    // After the welcome screen is usable, swap the placeholder box car for the real catalogue model.
    function enableVehicleModels() {
      if (!vehicleModelsDeferred) return;
      vehicleModelsDeferred = false;
      const customPaintHex = settings.customPaint === 'default'
        ? null
        : parseInt(settings.customPaint.replace('#', ''), 16);
      loadRealVehicleModel(currentVehicleKey, customPaintHex);
    }

    // Loads the catalogue GLB for a vehicle and swaps it in when ready. Returns immediately;
    // the procedural box model stays visible until the model arrives.
    function loadRealVehicleModel(vehicleKey, customPaintHex, buildId) {
      if (vehicleModelsDeferred) return;
      if (!window.MellowVehicles || !window.MellowVehicles.has(vehicleKey)) return;
      const id = buildId === undefined ? vehicleBuildId : buildId;
      window.MellowVehicles.load(vehicleKey).then(template => {
        if (id !== vehicleBuildId) return;   // player switched vehicle meanwhile
        mountVehicleRig(template.instantiate({ paint: customPaintHex }));
      }).catch(err => console.warn('[Mellow Miles vehicles] model failed, keeping box model:', err));
    }

    function mountVehicleRig(rig) {
      while (carBodyGroup.children.length > 0) carBodyGroup.remove(carBodyGroup.children[0]);
      wheels = [];
      exhaustFlames = [];
      cabinMeshes = [];
      turnSignalLights = [];
      reverseLightMaterials = [];
      underglowMesh = null;
      underglowLight = null;
      vehicleRig = rig;
      carBodyGroup.add(rig.root);
      wheels = rig.wheels;
      cabinMeshes = [rig.root];   // the cockpit view shows its own dashboard instead of the model
      const [hl, hr] = rig.headlightPositions;
      headSpotL.position.set(hl.x, hl.y, hl.z - 0.05);
      headSpotR.position.set(hr.x, hr.y, hr.z - 0.05);
      if (rig.flames) {
        const isEv = rig.flames === 'ev';
        [-0.42, 0.42].forEach(ex => {
          const flameGroup = new THREE.Group();
          flameGroup.position.set(ex, 0.38, rig.dims.rear);
          const outerGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
          outerGeo.rotateX(Math.PI / 2);
          outerGeo.translate(0, 0, 0.48);
          const outerMat = new THREE.MeshBasicMaterial({ color: isEv ? 0x06b6d4 : 0xf97316, transparent: true, opacity: 0.88 });
          const innerGeo = new THREE.ConeGeometry(0.055, 0.62, 8);
          innerGeo.rotateX(Math.PI / 2);
          innerGeo.translate(0, 0, 0.31);
          const innerMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.95 });
          flameGroup.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));
          flameGroup.visible = false;
          carBodyGroup.add(flameGroup);
          exhaustFlames.push({ group: flameGroup, outerMat, innerMat, isElectric: isEv });
        });
      }
      if (settings.underglowColor !== 'none') {
        const glowHex = parseInt(settings.underglowColor.replace('#', ''), 16);
        const glowGeo = new THREE.PlaneGeometry(rig.dims.width * 0.95, rig.dims.length * 0.92);
        glowGeo.rotateX(-Math.PI / 2);
        underglowMesh = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ color: glowHex, transparent: true, opacity: 0.55 }));
        underglowMesh.position.set(0, 0.06, 0);
        underglowLight = new THREE.PointLight(glowHex, 4, 7.5, 2);
        underglowLight.position.set(0, 0.35, 0);
        carBodyGroup.add(underglowMesh, underglowLight);
      }
    }

    buildPlayerVehicle('coupe');

    // =========================================================================
    // 5. ORIGINAL 3D LAHORE ROAD GEOMETRY & TERRAIN MATH
    // =========================================================================
    function getRoadWidth() {
      return BIOMES[currentBiomeKey].roadWidth || 10.6;
    }
    function getShoulderWidth() {
      return BIOMES[currentBiomeKey].shoulderWidth || 13.8;
    }

    function getRoadCenterAtZ(z) {
      if (settings.freeDrive) {
        return { x: 0, y: 0 };
      }
      const lType = BIOMES[currentBiomeKey].lahoreType;
      if (lType === 'mall') {
        // Grand straight colonial boulevard with gentle historic sweeps
        const x = Math.sin(z * 0.0022) * 18 + Math.cos(z * 0.0009) * 10;
        const y = Math.sin(z * 0.0025) * 1.4;
        return { x, y };
      }
      if (lType === 'androon') {
        // Winding old Walled City lanes
        const x = Math.sin(z * 0.011) * 26 + Math.cos(z * 0.0055) * 18;
        const y = Math.sin(z * 0.006) * 1.8;
        return { x, y };
      }
      if (lType === 'canal') {
        // Sweeping Lahore Canal curves with periodic underpass dips
        const x = Math.sin(z * 0.0042) * 44 + Math.cos(z * 0.0021) * 24;
        const underpassCycle = Math.sin(z * 0.0136);
        const y = underpassCycle < -0.78 ? (underpassCycle + 0.78) * 14 : Math.sin(z * 0.003) * 1.2;
        return { x, y };
      }
      if (lType === 'mmalam') {
        // Gulberg boulevard with Liberty Chowk roundabout curves
        const x = Math.sin(z * 0.0065) * 32 + Math.sin(z * 0.014) * 10;
        const y = Math.cos(z * 0.003) * 1.1;
        return { x, y };
      }
      if (lType === 'ring') {
        // High-speed Ring Road L-20 with elevated flyover grades
        const x = Math.sin(z * 0.0028) * 38 + Math.cos(z * 0.0014) * 20;
        const flyover = Math.max(0, Math.sin(z * 0.0085)) * 6.5;
        return { x, y: flyover };
      }
      if (lType === 'wagah') {
        // Grand GT Road heading east toward Wagah Border
        const x = Math.sin(z * 0.0031) * 28 + Math.cos(z * 0.0015) * 14;
        const y = Math.sin(z * 0.002) * 1.1;
        return { x, y };
      }

      // Scenic Valley / Coast / Midnight Pass
      const x =
        Math.sin(z * 0.0055) * 48 +
        Math.sin(z * 0.0023 + 1.1) * 36 +
        Math.cos(z * 0.0095) * 14;
      const y =
        Math.sin(z * 0.0042) * 9.5 +
        Math.cos(z * 0.0019 + 0.6) * 7.5 +
        Math.sin(z * 0.011) * 2.2;
      return { x, y };
    }

    function getRoadTangentAtZ(z) {
      const dz = 1.0;
      const p1 = getRoadCenterAtZ(z - dz);
      const p2 = getRoadCenterAtZ(z + dz);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy, 2 * dz);
      return {
        tx: dx / len,
        ty: dy / len,
        tz: (2 * dz) / len,
        yaw: Math.atan2(-dx, -2 * dz)
      };
    }

    function getTerrainHeightAt(x, z) {
      if (settings.freeDrive) return 0;
      const road = getRoadCenterAtZ(z);
      const distFromRoad = Math.abs(x - road.x);
      const halfShoulder = getShoulderWidth() * 0.5;
      if (distFromRoad <= halfShoulder) {
        return road.y - 0.05;
      }
      const lType = BIOMES[currentBiomeKey].lahoreType;
      if (lType) {
        if (lType === 'canal' && x > road.x + halfShoulder && x < road.x + halfShoulder + 16) {
          return road.y - 1.35;
        }
        return road.y - 0.06;
      }
      const excess = distFromRoad - halfShoulder;
      const blend = Math.min(excess / 26, 1.0);
      const ridge =
        Math.abs(Math.sin(x * 0.025 + z * 0.008)) * 22 +
        Math.cos(x * 0.014 - z * 0.012) * 10 +
        Math.sin(z * 0.005) * 6;
      return road.y - 0.15 + blend * blend * ridge;
    }

    // =========================================================================
    // 6. AUTHENTIC 3D LAHORE LANDMARK & BUILDING GENERATORS
    // =========================================================================
    function createSignboardTexture(topText, bottomText, bgHex = '#065f46', accentHex = '#fbbf24') {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, 500, 116);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px Overpass, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(topText, 256, bottomText ? 44 : 64);

      if (bottomText) {
        ctx.fillStyle = accentHex;
        ctx.font = '600 22px Overpass, sans-serif';
        ctx.fillText(bottomText, 256, 88);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.anisotropy = 4;
      return tex;
    }

    const SIGN_TEXTURES = {
      gate: createSignboardTexture('DELHI GATE • دہلی گیٹ', 'ANDROON LAHORE WALLED CITY', '#7c2d12', '#fde047'),
      mall: createSignboardTexture('THE MALL • مال روڈ', 'BADSHAHI MOSQUE | GPO | ANARKALI', '#065f46', '#fef08a'),
      canal: createSignboardTexture('CANAL BANK ROAD • نہر', 'THOKAR NIAZ BAIG | FC COLLEGE', '#065f46', '#a7f3d0'),
      mmalam: createSignboardTexture('MM ALAM & LIBERTY', 'GULBERG • GADDAFI STADIUM', '#1e3a8a', '#38bdf8'),
      ring: createSignboardTexture('LAHORE RING ROAD L-20', 'ALLAMA IQBAL AIRPORT | DHA', '#065f46', '#facc15'),
      wagah: createSignboardTexture('BAB-E-AZADI • واہگہ بارڈر', 'PAKISTAN — WAGAH BORDER GATE', '#065f46', '#f8fafc'),
      chai: createSignboardTexture('QUETTA CHAI HOTEL • چائے', 'KARAK CHAI & PARATHA PITSTOP', '#78350f', '#fde047')
    };

    function createFacadeTexture(wallColor, frameColor, glassColor, floors, windowsPerFloor) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = wallColor;
      ctx.fillRect(0, 0, c.width, c.height);
      const floorHeight = c.height / floors;
      const windowWidth = 34;
      const gap = (c.width - windowsPerFloor * windowWidth) / (windowsPerFloor + 1);
      for (let floor = 0; floor < floors; floor++) {
        const top = floor * floorHeight;
        ctx.fillStyle = frameColor;
        ctx.fillRect(0, top, c.width, 4);
        for (let win = 0; win < windowsPerFloor; win++) {
          const x = gap + win * (windowWidth + gap);
          const y = top + 10;
          ctx.fillStyle = frameColor;
          ctx.fillRect(x - 3, y - 3, windowWidth + 6, floorHeight - 22);
          ctx.fillStyle = glassColor;
          ctx.fillRect(x, y, windowWidth, floorHeight - 28);
          ctx.fillStyle = 'rgba(255,255,255,0.2)';
          ctx.fillRect(x + 4, y + 3, 3, Math.max(2, floorHeight - 36));
          ctx.fillStyle = frameColor;
          ctx.fillRect(x - 4, y + floorHeight - 34, windowWidth + 8, 3);
        }
      }
      const texture = new THREE.CanvasTexture(c);
      texture.anisotropy = 4;
      return texture;
    }

    const mallFacadeTexture = createFacadeTexture('#8f3428', '#e7c89a', '#29394a', 4, 4);
    const haveliFacadeTexture = createFacadeTexture('#9a4f2d', '#4b2517', '#dcae66', 3, 3);
    const plazaFacadeTexture = createFacadeTexture('#1b2c3b', '#607686', '#2487a5', 5, 5);

    const streetLampBulbMat = new THREE.MeshBasicMaterial({ color: 0x64748b });
    const fairyLightBulbMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

    function createStreetLamp() {
      const group = new THREE.Group();
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6.2, 8), poleMat);
      pole.position.y = 3.1;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.08), poleMat);
      arm.position.set(0.6, 6.1, 0);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), streetLampBulbMat);
      bulb.position.set(1.2, 5.95, 0);
      group.add(pole, arm, bulb);
      return group;
    }

    function createAndroonFairyString(roadW) {
      const group = new THREE.Group();
      const span = roadW + 3.2;
      const wire = new THREE.Mesh(
        new THREE.BoxGeometry(span, 0.04, 0.04),
        new THREE.MeshBasicMaterial({ color: 0x1e293b })
      );
      wire.position.y = 6.4;
      group.add(wire);

      const bulbCount = 7;
      for (let i = 0; i < bulbCount; i++) {
        const bx = -span * 0.42 + (i / (bulbCount - 1)) * span * 0.84;
        const sag = Math.sin((i / (bulbCount - 1)) * Math.PI) * 0.45;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 6), fairyLightBulbMat);
        bulb.position.set(bx, 6.25 - sag, 0);
        group.add(bulb);
      }
      return group;
    }

    function createMinarEPakistan() {
      const group = new THREE.Group();
      const baseMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.75 });
      const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.65, roughness: 0.25 });

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 9.5, 2.2, 8), baseMat);
      plinth.position.y = 1.1;
      const petalBase = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 6.2, 3.6, 10), marbleMat);
      petalBase.position.y = 3.8;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 3.6, 26, 10), marbleMat);
      shaft.position.y = 18.0;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 10), goldMat);
      dome.position.y = 31.8;
      group.add(plinth, petalBase, shaft, dome);
      return group;
    }

    function createBadshahiMosque() {
      const group = new THREE.Group();
      const redStone = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.72 });
      const marble = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
      const gold = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.25 });

      const platform = new THREE.Mesh(new THREE.BoxGeometry(28, 2.2, 24), redStone);
      platform.position.y = 1.1;
      const prayerHall = new THREE.Mesh(new THREE.BoxGeometry(22, 8.5, 11), redStone);
      prayerHall.position.set(0, 6.2, -3);
      const centralArch = new THREE.Mesh(new THREE.BoxGeometry(7.5, 10.5, 11.4), redStone);
      centralArch.position.set(0, 7.2, -3);

      // Three White Marble Onion Domes
      [0, -6.8, 6.8].forEach((dx, idx) => {
        const r = idx === 0 ? 3.8 : 2.6;
        const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), marble);
        dome.position.set(dx, idx === 0 ? 13.5 : 11.8, -3);
        const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 2.2, 8), gold);
        finial.position.set(dx, (idx === 0 ? 13.5 : 11.8) + r + 0.8, -3);
        group.add(dome, finial);
      });

      // Four Corner Minarets
      [[-12.5, -10.5], [12.5, -10.5], [-12.5, 10.5], [12.5, 10.5]].forEach(([mx, mz]) => {
        const minar = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.45, 21, 12), redStone);
        minar.position.set(mx, 11.5, mz);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 10), marble);
        cap.position.set(mx, 22.4, mz);
        group.add(minar, cap);
      });

      group.add(platform, prayerHall, centralArch);
      return group;
    }

    function createShahiQilaGate() {
      const group = new THREE.Group();
      const fortBrick = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.78 });
      const tileAccent = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 });
      const marble = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.35 });

      const wall = new THREE.Mesh(new THREE.BoxGeometry(24, 11, 8), fortBrick);
      wall.position.y = 5.5;
      [-4.2, 4.2].forEach(bx => {
        const bastion = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 13.5, 14), fortBrick);
        bastion.position.set(bx, 6.75, 3.5);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 10), marble);
        dome.position.set(bx, 14.0, 3.5);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(2.72, 2.72, 1.2, 14), tileAccent);
        band.position.set(bx, 9.5, 3.5);
        group.add(bastion, dome, band);
      });
      group.add(wall);
      return group;
    }

    function createChauburjiMonument() {
      const group = new THREE.Group();
      const brick = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.7 });
      const blueTile = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.35 });

      const archBase = new THREE.Mesh(new THREE.BoxGeometry(11, 8.5, 11), brick);
      archBase.position.y = 4.25;
      [[-4.8, -4.8], [4.8, -4.8], [-4.8, 4.8], [4.8, 4.8]].forEach(([mx, mz]) => {
        const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 14.5, 10), brick);
        tower.position.set(mx, 7.25, mz);
        const tileRing = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 2.2, 10), blueTile);
        tileRing.position.set(mx, 11.5, mz);
        group.add(tower, tileRing);
      });
      group.add(archBase);
      return group;
    }

    function createWalledCityGate(roadW) {
      const group = new THREE.Group();
      const brickMat = new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.78 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.4 });
      const halfSpan = roadW * 0.5 + 1.8;

      [-halfSpan, halfSpan].forEach(px => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 9.5, 3.6), brickMat);
        pillar.position.set(px, 4.75, 0);
        const cupola = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), goldMat);
        cupola.position.set(px, 10.2, 0);
        group.add(pillar, cupola);
      });
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 3.2, 2.4, 3.4), brickMat);
      lintel.position.set(0, 8.4, 0);
      const signFace = new THREE.Mesh(
        new THREE.PlaneGeometry(halfSpan * 1.75, 1.5),
        new THREE.MeshBasicMaterial({ map: SIGN_TEXTURES.gate })
      );
      signFace.position.set(0, 8.4, 1.74);
      group.add(lintel, signFace);
      return group;
    }
    function createHighwayGantry(roadW, routeType = 'mall') {
      const group = new THREE.Group();
      const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.35 });
      const signMat = new THREE.MeshStandardMaterial({ color: 0x065f46, roughness: 0.45 });
      const borderMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      const halfSpan = roadW * 0.5 + 1.4;

      [-halfSpan, halfSpan].forEach(px => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 7.6, 10), steelMat);
        post.position.set(px, 3.8, 0);
        group.add(post);
      });
      const board = new THREE.Mesh(new THREE.BoxGeometry(roadW + 1.2, 1.85, 0.25), signMat);
      board.position.set(0, 6.8, 0);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(roadW + 1.4, 2.0, 0.2), borderMat);
      trim.position.set(0, 6.8, 0);

      const tex = SIGN_TEXTURES[routeType] || SIGN_TEXTURES.mall;
      const signFront = new THREE.Mesh(
        new THREE.PlaneGeometry(roadW + 0.9, 1.65),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      signFront.position.set(0, 6.8, 0.15);
      group.add(trim, board, signFront);
      return group;
    }

    function createWagahBorderGate(roadW) {
      const group = new THREE.Group();
      const whiteMarble = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
      const emeraldMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.45 });
      const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.7, roughness: 0.25 });
      const halfSpan = roadW * 0.5 + 2.2;

      [-halfSpan, halfSpan].forEach(px => {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(3.6, 12.5, 4.0), whiteMarble);
        tower.position.set(px, 6.25, 0);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 10), emeraldMat);
        dome.position.set(px, 13.4, 0);
        group.add(tower, dome);
      });
      const arch = new THREE.Mesh(new THREE.BoxGeometry(halfSpan * 2 + 3.8, 2.8, 3.8), emeraldMat);
      arch.position.set(0, 10.6, 0);
      const signBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(halfSpan * 1.8, 1.75),
        new THREE.MeshBasicMaterial({ map: SIGN_TEXTURES.wagah })
      );
      signBoard.position.set(0, 10.6, 1.94);
      const crescent = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.22, 8, 16), goldMat);
      crescent.position.set(0, 13.2, 0);
      group.add(arch, signBoard, crescent);
      return group;
    }

    function createChaiDhabaStop() {
      const group = new THREE.Group();
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.6 });
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

      const stall = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.2, 4.0), woodMat);
      stall.position.y = 1.6;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.35, 5.4), canopyMat);
      roof.position.y = 3.4;
      const signBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(5.4, 1.1),
        new THREE.MeshBasicMaterial({ map: SIGN_TEXTURES.chai })
      );
      signBoard.position.set(0, 4.15, 2.2);
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), glowMat);
      lantern.position.set(0, 2.7, 2.3);
      group.add(stall, roof, signBoard, lantern);
      return group;
    }

    function createCanalBridge(roadW) {
      const group = new THREE.Group();
      const brickMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.78 });
      const deckMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
      const span = roadW + 24;

      const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 0.9, 7.5), deckMat);
      deck.position.set(8, 5.2, 0);
      [-3.5, 3.5].forEach(rz => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 1.1, 0.35), brickMat);
        rail.position.set(8, 6.1, rz);
        group.add(rail);
      });
      [-roadW * 0.5 - 1.5, roadW * 0.5 + 1.5, roadW * 0.5 + 18].forEach(px => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.2, 7.2), brickMat);
        pier.position.set(px, 2.6, 0);
        group.add(pier);
      });
      group.add(deck);
      return group;
    }

    function createSpeedCameraPost() {
      const group = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.18, 5.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6 })
      );
      pole.position.y = 2.7;
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.95, 0.65),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 })
      );
      box.position.y = 5.1;
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.12, 10),
        new THREE.MeshBasicMaterial({ color: 0xf43f5e })
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 5.1, 0.34);
      group.add(pole, box, lens);
      return group;
    }

    function createMallHeritageBuilding(seed) {
      const group = new THREE.Group();
      const h = 10.5 + (seed % 4) * 2.4;
      const w = 9.5 + (seed % 3) * 2.0;
      const d = 10.0;
      const brickMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: mallFacadeTexture, roughness: 0.72 });
      const sandstoneMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 });

      const main = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brickMat);
      main.position.y = h * 0.5;
      main.castShadow = true;

      const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.9, d + 0.6), sandstoneMat);
      cornice.position.y = h + 0.2;

      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 10), sandstoneMat);
      dome.position.y = h + 1.8;

      group.add(main, cornice, dome);
      return group;
    }

    function createAndroonHaveli(seed) {
      const group = new THREE.Group();
      const h = 8.5 + (seed % 3) * 2.2;
      const w = 6.2;
      const d = 7.4;
      const brickMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: haveliFacadeTexture, roughness: 0.82 });
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.75 });
      const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brickMat);
      body.position.y = h * 0.5;
      const jharokha = new THREE.Mesh(new THREE.BoxGeometry(w + 1.1, 1.8, 3.2), woodMat);
      jharokha.position.set(0, 4.6, 0);
      const windowGlow = new THREE.Mesh(new THREE.BoxGeometry(w + 1.15, 0.8, 2.2), lightMat);
      windowGlow.position.set(0, 4.6, 0);

      group.add(body, jharokha, windowGlow);
      return group;
    }

    function createGulbergPlaza(seed) {
      const group = new THREE.Group();
      const floors = 2 + (seed % 4);
      const h = floors * 3.6;
      const w = 8.4 + (seed % 3) * 1.6;
      const d = 9.2;
      const facadeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: plazaFacadeTexture, roughness: 0.35, metalness: 0.45 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: plazaFacadeTexture, roughness: 0.15, metalness: 0.75 });
      const neonColors = [0x38bdf8, 0xfbbf24, 0xf43f5e, 0x34d399];
      const neonMat = new THREE.MeshBasicMaterial({ color: neonColors[seed % neonColors.length] });

      const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat);
      frame.position.y = h * 0.5;
      frame.castShadow = true;

      const glassFront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, h - 1.2, d - 1.4), glassMat);
      glassFront.position.y = h * 0.5;

      const signStrip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.42, d + 0.35), neonMat);
      signStrip.position.y = 3.4;

      group.add(frame, glassFront, signStrip);
      return group;
    }

    function createTree(type, seed) {
      const tree = new THREE.Group();
      const fMat = foliageMats[seed % foliageMats.length];
      if (type === 'palm') {
        const h = 7.5 + (seed % 4) * 1.4;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, h, 7), trunkMat);
        trunk.position.y = h * 0.5;
        tree.add(trunk);
        for (let b = 0; b < 5; b++) {
          const frond = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.8, 5), fMat);
          frond.position.y = h;
          frond.rotation.z = 0.85;
          frond.rotation.y = (b / 5) * Math.PI * 2;
          tree.add(frond);
        }
      } else if (type === 'banyan') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.72, 4.2, 8), trunkMat);
        trunk.position.y = 2.1;
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(3.4 + (seed % 3) * 0.5, 1), fMat);
        canopy.position.y = 5.4;
        canopy.scale.set(1.25, 0.78, 1.25);
        tree.add(trunk, canopy);
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 3.2, 7), trunkMat);
        trunk.position.y = 1.6;
        const c1 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.6, 7), fMat);
        c1.position.y = 4.6;
        const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.8, 7), fMat);
        c2.position.y = 6.9;
        tree.add(trunk, c1, c2);
      }
      return tree;
    }

    // =========================================================================
    // 7. CHUNK-BASED ENDLESS PROCEDURAL WORLD & SOLID OBSTACLES
    // =========================================================================
    const CHUNK_LENGTH = 60;
    const CHUNK_SEGMENTS = 14;
    const CHUNKS_AHEAD = 8;
    const CHUNKS_BEHIND = 3;

    const chunks = new Map();
    const worldObstacles = [];
    const chaiZones = [];
    const speedCameras = [];

    function clearAllChunks() {
      for (const [, chunk] of chunks) {
        scene.remove(chunk.group);
      }
      chunks.clear();
      worldObstacles.length = 0;
      chaiZones.length = 0;
      speedCameras.length = 0;
    }

    function buildChunk(chunkIndex) {
      const group = new THREE.Group();
      const zStart = -chunkIndex * CHUNK_LENGTH;
      const zEnd = -(chunkIndex + 1) * CHUNK_LENGTH;
      const dz = (zEnd - zStart) / CHUNK_SEGMENTS;

      const biome = BIOMES[currentBiomeKey];
      const lType = biome.lahoreType;
      const roadW = getRoadWidth();
      const shoulderW = getShoulderWidth();
      const halfRoad = roadW * 0.5;
      const halfShoulder = shoulderW * 0.5;

      const roadPositions = [];
      const roadUvs = [];
      const roadIndices = [];
      const shoulderPositions = [];
      const shoulderIndices = [];
      const groundPositions = [];
      const groundIndices = [];
      const waterPositions = [];
      const waterIndices = [];

      const groundHalfSpan = 175;
      const groundCols = 16;

      for (let i = 0; i <= CHUNK_SEGMENTS; i++) {
        const z = zStart + i * dz;
        const rc = getRoadCenterAtZ(z);

        // Road surface ribbon
        roadPositions.push(rc.x - halfRoad, rc.y + 0.02, z);
        roadPositions.push(rc.x + halfRoad, rc.y + 0.02, z);
        roadUvs.push(0, -z / 24, 1, -z / 24);

        // Shoulder ribbon
        shoulderPositions.push(rc.x - halfShoulder, rc.y, z);
        shoulderPositions.push(rc.x + halfShoulder, rc.y, z);

        // Surrounding terrain grid
        for (let c = 0; c <= groundCols; c++) {
          const u = c / groundCols;
          const gx = rc.x + (u - 0.5) * 2 * groundHalfSpan;
          const gy = getTerrainHeightAt(gx, z);
          groundPositions.push(gx, gy, z);
        }

        // Canal / Coastal water ribbon
        if (biome.waterEnabled && !settings.freeDrive) {
          const wStart = rc.x + halfShoulder + 1.2;
          const wEnd = wStart + (lType === 'canal' ? 14.5 : 85);
          waterPositions.push(wStart, rc.y - 0.65, z);
          waterPositions.push(wEnd, rc.y - 0.65, z);
        }

        if (i < CHUNK_SEGMENTS) {
          const rBase = i * 2;
          roadIndices.push(rBase, rBase + 1, rBase + 2);
          roadIndices.push(rBase + 1, rBase + 3, rBase + 2);

          shoulderIndices.push(rBase, rBase + 1, rBase + 2);
          shoulderIndices.push(rBase + 1, rBase + 3, rBase + 2);

          if (biome.waterEnabled && !settings.freeDrive) {
            waterIndices.push(rBase, rBase + 1, rBase + 2);
            waterIndices.push(rBase + 1, rBase + 3, rBase + 2);
          }

          const gRow1 = i * (groundCols + 1);
          const gRow2 = (i + 1) * (groundCols + 1);
          for (let c = 0; c < groundCols; c++) {
            groundIndices.push(gRow1 + c, gRow1 + c + 1, gRow2 + c);
            groundIndices.push(gRow1 + c + 1, gRow2 + c + 1, gRow2 + c);
          }
        }
      }

      if (!settings.freeDrive) {
        const roadGeo = new THREE.BufferGeometry();
        roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
        roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
        roadGeo.setIndex(roadIndices);
        roadGeo.computeVertexNormals();
        const roadMesh = new THREE.Mesh(roadGeo, roadMat);
        roadMesh.receiveShadow = true;
        group.add(roadMesh);

        const shoulderGeo = new THREE.BufferGeometry();
        shoulderGeo.setAttribute('position', new THREE.Float32BufferAttribute(shoulderPositions, 3));
        shoulderGeo.setIndex(shoulderIndices);
        shoulderGeo.computeVertexNormals();
        const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
        shoulderMesh.receiveShadow = true;
        group.add(shoulderMesh);
      }

      const groundGeo = new THREE.BufferGeometry();
      groundGeo.setAttribute('position', new THREE.Float32BufferAttribute(groundPositions, 3));
      groundGeo.setIndex(groundIndices);
      groundGeo.computeVertexNormals();
      const groundMesh = new THREE.Mesh(groundGeo, chunkIndex % 2 === 0 ? groundMat : groundAltMat);
      groundMesh.receiveShadow = true;
      group.add(groundMesh);

      if (waterPositions.length > 0) {
        const waterGeo = new THREE.BufferGeometry();
        waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
        waterGeo.setIndex(waterIndices);
        waterGeo.computeVertexNormals();
        const waterMesh = new THREE.Mesh(waterGeo, waterMat);
        group.add(waterMesh);
      }

      // Dashed Center Lines & Edge Lines
      if (!settings.freeDrive) {
        for (let i = 0; i < CHUNK_SEGMENTS; i += 2) {
          const zMid = zStart + (i + 0.5) * dz;
          const rc = getRoadCenterAtZ(zMid);
          const tang = getRoadTangentAtZ(zMid);
          const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.24, Math.abs(dz) * 1.15), lineMat);
          dash.rotation.x = -Math.PI / 2;
          dash.rotation.z = tang.yaw;
          dash.position.set(rc.x, rc.y + 0.04, zMid);
          group.add(dash);
        }

        if (lType && Math.abs(chunkIndex) % 4 === 1) {
          const crossingZ = (zStart + zEnd) * 0.5;
          const stripeCount = 8;
          for (let stripe = 0; stripe < stripeCount; stripe++) {
            const stripeZ = crossingZ + (stripe - (stripeCount - 1) * 0.5) * 0.9;
            const stripeRoad = getRoadCenterAtZ(stripeZ);
            const stripeTangent = getRoadTangentAtZ(stripeZ);
            const marking = new THREE.Mesh(
              new THREE.PlaneGeometry(roadW - 1.2, 0.54),
              crosswalkMat
            );
            marking.rotation.x = -Math.PI / 2;
            marking.rotation.y = stripeTangent.yaw;
            marking.position.set(stripeRoad.x, stripeRoad.y + 0.055, stripeZ);
            group.add(marking);
          }
        }
      }

      // Scenery, Lahore Architecture, Landmarks & Solid Collision Registration
      const itemCount = settings.freeDrive ? 5 : 8;
      for (let i = 0; i < itemCount; i++) {
        const seedBase = Math.abs(chunkIndex * 100 + i);
        const frac = (i + 0.5) / itemCount;
        const z = zStart + frac * (zEnd - zStart);
        const rc = getRoadCenterAtZ(z);
        const side = i % 2 === 0 ? -1 : 1;

        if (settings.freeDrive) {
          const rx = ((seedBase * 37) % 240) - 120;
          const tree = createTree(biome.treeType, seedBase);
          tree.position.set(rx, 0, z);
          group.add(tree);
          continue;
        }

        if (lType === 'androon') {
          // Dense Walled City Havelis on both sides + overhead fairy lights
          const haveli = createAndroonHaveli(seedBase);
          const hx = rc.x + side * (halfShoulder + 3.2);
          haveli.position.set(hx, rc.y, z);
          group.add(haveli);
          worldObstacles.push({ chunkIndex, x: hx, z, radius: 3.1 });
          if (i % 3 === 0) {
            const fairy = createAndroonFairyString(roadW);
            fairy.position.set(rc.x, rc.y, z);
            group.add(fairy);
          }
        } else if (lType === 'mall') {
          if (i % 2 === 0) {
            const bldg = createMallHeritageBuilding(seedBase);
            const bx = rc.x + side * (halfShoulder + 6.5);
            bldg.position.set(bx, rc.y, z);
            group.add(bldg);
            worldObstacles.push({ chunkIndex, x: bx, z, radius: 4.8 });
          } else {
            const tree = createTree('banyan', seedBase);
            const tx = rc.x + side * (halfShoulder + 2.2);
            tree.position.set(tx, rc.y, z);
            group.add(tree);
            worldObstacles.push({ chunkIndex, x: tx, z, radius: 0.9 });
          }
          if (i % 3 === 1) {
            const lamp = createStreetLamp();
            lamp.position.set(rc.x - (halfShoulder + 0.5), rc.y, z);
            group.add(lamp);
          }
        } else if (lType === 'canal') {
          // Trees & streetlights on left bank; right side is the Lahore Canal
          if (side === -1) {
            const tree = createTree('banyan', seedBase);
            const tx = rc.x - (halfShoulder + 2.6);
            tree.position.set(tx, rc.y, z);
            group.add(tree);
            worldObstacles.push({ chunkIndex, x: tx, z, radius: 0.9 });
            if (i % 4 === 0) {
              const lamp = createStreetLamp();
              lamp.position.set(rc.x - (halfShoulder + 0.5), rc.y, z);
              group.add(lamp);
            }
          } else {
            // Canal safety embankment collision point
            worldObstacles.push({ chunkIndex, x: rc.x + halfShoulder + 3.8, z, radius: 2.2 });
          }
        } else if (lType === 'mmalam') {
          const plaza = createGulbergPlaza(seedBase);
          const px = rc.x + side * (halfShoulder + 5.8);
          plaza.position.set(px, rc.y, z);
          group.add(plaza);
          worldObstacles.push({ chunkIndex, x: px, z, radius: 4.2 });
          if (i % 3 === 0) {
            const lamp = createStreetLamp();
            lamp.position.set(rc.x + side * (halfShoulder + 0.5), rc.y, z);
            lamp.scale.x = -side;
            group.add(lamp);
          }
        } else if (lType === 'ring' || lType === 'wagah') {
          // Concrete Jersey Barrier posts + palms
          const barrier = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 0.95, CHUNK_LENGTH / itemCount),
            new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 })
          );
          const bx = rc.x + side * (halfShoulder + 0.4);
          barrier.position.set(bx, rc.y + 0.45, z);
          group.add(barrier);
          worldObstacles.push({ chunkIndex, x: bx, z, radius: 0.9 });
        } else {
          // Scenic Alpine / Coast / Midnight trees & boulders
          const offset = halfShoulder + 4.5 + (seedBase % 28);
          const tx = rc.x + side * offset;
          const ty = getTerrainHeightAt(tx, z);
          const tree = createTree(biome.treeType, seedBase);
          tree.position.set(tx, ty, z);
          group.add(tree);
          worldObstacles.push({ chunkIndex, x: tx, z, radius: 0.95 });
        }
      }

      // Iconic Lahore 3D Landmarks placed at regular route intervals
      if (!settings.freeDrive && biome.landmarks) {
        const chunkDistStart = chunkIndex * CHUNK_LENGTH;
        const chunkDistEnd = (chunkIndex + 1) * CHUNK_LENGTH;

        biome.landmarks.forEach(lm => {
          const k = Math.floor((chunkDistEnd - lm.offset) / lm.interval);
          const lmDist = k * lm.interval + lm.offset;
          if (lmDist >= chunkDistStart && lmDist < chunkDistEnd && k >= 0) {
            const zLm = -lmDist;
            const rc = getRoadCenterAtZ(zLm);

            if (lm.type === 'gate') {
              const gate = createWalledCityGate(roadW);
              gate.position.set(rc.x, rc.y, zLm);
              group.add(gate);
              const span = roadW * 0.5 + 1.8;
              worldObstacles.push({ chunkIndex, x: rc.x - span, z: zLm, radius: 1.7 });
              worldObstacles.push({ chunkIndex, x: rc.x + span, z: zLm, radius: 1.7 });
            } else if (lm.type === 'bridge') {
              const bridge = createCanalBridge(roadW);
              bridge.position.set(rc.x, rc.y, zLm);
              group.add(bridge);
            } else if (lm.type === 'gantry') {
              const gantry = createHighwayGantry(roadW, lType || 'mall');
              gantry.position.set(rc.x, rc.y, zLm);
              group.add(gantry);
            } else if (lm.type === 'badshahi') {
              const mosque = createBadshahiMosque();
              const lx = rc.x + (lm.side || -1) * (halfShoulder + 19);
              mosque.position.set(lx, rc.y, zLm);
              group.add(mosque);
              worldObstacles.push({ chunkIndex, x: lx, z: zLm, radius: 13.5 });

              const minar = createMinarEPakistan();
              minar.position.set(rc.x + 26, rc.y, zLm - 18);
              group.add(minar);
            } else if (lm.type === 'fort') {
              const fort = createShahiQilaGate();
              const lx = rc.x + (lm.side || 1) * (halfShoulder + 15);
              fort.position.set(lx, rc.y, zLm);
              group.add(fort);
            } else if (lm.type === 'liberty' || lm.type === 'plaza' || lm.type === 'stadium' || lm.type === 'wagah_stadium') {
              const mon = createChauburjiMonument();
              const lx = rc.x + (lm.side || 1) * (halfShoulder + 12);
              mon.position.set(lx, rc.y, zLm);
              group.add(mon);
              worldObstacles.push({ chunkIndex, x: lx, z: zLm, radius: 5.5 });
            } else if (lm.type === 'wagah_gate') {
              const gate = createWagahBorderGate(roadW);
              gate.position.set(rc.x, rc.y, zLm);
              group.add(gate);
              const span = roadW * 0.5 + 2.2;
              worldObstacles.push({ chunkIndex, x: rc.x - span, z: zLm, radius: 1.9 });
              worldObstacles.push({ chunkIndex, x: rc.x + span, z: zLm, radius: 1.9 });
            } else {
              const plaza = createMallHeritageBuilding(chunkIndex + 7);
              const lx = rc.x + (lm.side || 1) * (halfShoulder + 9);
              plaza.position.set(lx, rc.y, zLm);
              group.add(plaza);
              worldObstacles.push({ chunkIndex, x: lx, z: zLm, radius: 4.8 });
            }
          }
        });
      }

      // Elevated Orange Line Metro Viaduct on Mall Road
      if (!settings.freeDrive && lType === 'mall') {
        const zMid = (zStart + zEnd) * 0.5;
        const rcMid = getRoadCenterAtZ(zMid);
        const trackX = rcMid.x - (halfShoulder + 3.8);
        const deck = new THREE.Mesh(
          new THREE.BoxGeometry(4.4, 0.9, CHUNK_LENGTH + 1),
          new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
        );
        deck.position.set(trackX, rcMid.y + 8.5, zMid);
        const orangeStripe = new THREE.Mesh(
          new THREE.BoxGeometry(4.5, 0.35, CHUNK_LENGTH + 1),
          new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 })
        );
        orangeStripe.position.set(trackX, rcMid.y + 8.85, zMid);
        const pillar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.85, 1.05, 8.5, 10),
          new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.75 })
        );
        pillar.position.set(trackX, rcMid.y + 4.25, zMid);
        group.add(deck, orangeStripe, pillar);
      }

      // Roadside Chai Dhaba Pitstops (Every 4 chunks on Lahore routes)
      if (!settings.freeDrive && lType && Math.abs(chunkIndex) % 4 === 2) {
        const zChai = (zStart + zEnd) * 0.5;
        const rcChai = getRoadCenterAtZ(zChai);
        const cx = rcChai.x - (halfShoulder + 3.2);
        const dhaba = createChaiDhabaStop();
        dhaba.position.set(cx, rcChai.y, zChai);
        group.add(dhaba);
        chaiZones.push({ chunkIndex, x: rcChai.x - halfRoad * 0.65, z: zChai, collected: false });
      }

      // Speed Cameras (Every 5 chunks on Ring Road / Canal / Wagah)
      if (!settings.freeDrive && (lType === 'ring' || lType === 'canal' || lType === 'wagah') && Math.abs(chunkIndex) % 5 === 3) {
        const zCam = (zStart + zEnd) * 0.5;
        const rcCam = getRoadCenterAtZ(zCam);
        const camPost = createSpeedCameraPost();
        camPost.position.set(rcCam.x + halfShoulder + 0.8, rcCam.y, zCam);
        group.add(camPost);
        speedCameras.push({ chunkIndex, z: zCam, triggered: false });
      }

      scene.add(group);
      chunks.set(chunkIndex, { group });
    }

    // =========================================================================
    // 7B. CITY ROAD NETWORK MODE (js/road-network.js, road-generator.js, ...)
    // =========================================================================
    let cityWorld = null;
    let realWorld = null;   // real-street layer: place boards, location banner, GPS, street map
    let logbook = null;     // places stamped by driving past their signs (saved per city)
    let cityTraffic = null;
    let cityNav = null;
    let cityMissions = null;
    let cityPhysics = null;
    let cityPhysicsReady = false;
    let cityPhysicsStarted = false;
    let cityBuildFailed = false;
    let cityActive = false;
    let cityInitialTraffic = true;
    let cityRedLightCooldown = 0;
    const cityPrevPos = { x: 0, z: 0 };

    function isCityBiome() {
      return BIOMES[currentBiomeKey].lahoreType === 'city' && !settings.freeDrive;
    }

    function isCityMode() {
      return cityActive && cityWorld !== null;
    }

    // Real-street maps (assets/maps/<key>.json) load in the background; the city is built once
    // its map has arrived. One city lives per page: switching to another map reloads the page.
    const cityMaps = {};
    const cityMapLoading = {};
    let cityWorldMapKey = null;
    function wantedCityMap() {
      return BIOMES[currentBiomeKey].cityMap || null;
    }
    const cityMapFailed = {};
    function loadCityMap(key) {
      if (cityMaps[key] || cityMapLoading[key]) return;
      cityMapLoading[key] = fetch(`assets/maps/${key}.json`)
        .then(r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then(map => {
          if (!map.tiles) return map;
          // Tiled map: fetch the tiles around the spawn with it, so the first frame has buildings;
          // the rest stream in while driving (MellowCity world.updateLod)
          map._base = 'assets/maps/';
          map._tileData = {};
          const { size, x0, z0, items } = map.tiles;
          const near = items.filter(t => Math.hypot(
            Math.max(x0 + t.i * size - map.spawn.x, 0, map.spawn.x - x0 - (t.i + 1) * size),
            Math.max(z0 + t.j * size - map.spawn.z, 0, map.spawn.z - z0 - (t.j + 1) * size)) < 250);
          return Promise.all(near.map(t => fetch(map._base + t.file)
            .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .then(data => { map._tileData[t.i + '_' + t.j] = data; }))).then(() => map);
        })
        .then(map => {
          cityMaps[key] = map;
          if (wantedCityMap() === key && !cityWorld) applyBiome(currentBiomeKey);
        })
        .catch(err => {
          console.error(`[Mellow Miles city] Map ${key} failed to load`, err);
          cityMapFailed[key] = true;
          showEventToast('The real-streets map failed to load; see console.', 'bg-rose-500');
        });
    }

    function ensureCityWorld() {
      const mapKey = wantedCityMap();
      if (cityWorld) return cityWorldMapKey === mapKey ? cityWorld : null;
      if (cityBuildFailed) return null;
      if (mapKey && !cityMaps[mapKey]) {
        loadCityMap(mapKey);
        return null;
      }
      if (!window.MellowCity || typeof MellowCity.createWorld !== 'function') {
        cityBuildFailed = true;
        console.error('[Mellow Miles city] City network modules are not loaded.');
        showEventToast('City network modules missing; using the classic road.', 'bg-rose-500');
        return null;
      }
      try {
        cityWorld = MellowCity.createWorld({
          roadMat: roadMat.clone(),   // the city's asphalt gets its own photographic textures
          waterMat,
          streetLampBulbMat,
          createBadshahiMosque,
          createMinarEPakistan,
          createShahiQilaGate,
          createChauburjiMonument,
          createWalledCityGate,
          createChaiDhabaStop
        }, mapKey ? cityMaps[mapKey] : undefined);
        cityWorldMapKey = mapKey;
        cityPhysicsReady = false;
        cityPhysicsStarted = false;   // Rapier (~1.7 MB gzip) loads on Start Driving, not on boot
        cityWorld.group.visible = false;
        scene.add(cityWorld.group);
        cityMaterials = null;   // ~2 MB of PBR photos stream in after Start Driving
        // The city is static: bake its matrices once instead of recomputing thousands every frame
        cityWorld.group.updateMatrixWorld(true);
        cityWorld.group.traverse(obj => {
          obj.matrixAutoUpdate = false;
        });
        cityTraffic = MellowCity.createTraffic(cityWorld, {
          vehicles: ambientVehicles,
          profiles: MellowVehicleSystems.trafficProfiles,
          scene,
          extraCount: 14
        });
        // Real vehicle models for traffic, drawn with instancing (src/traffic-models.js).
        // Only create the renderer here; the ~11 MB of GLBs are fetched after the city is
        // ready (see maybeLoadTrafficModels) so they don't slow down first paint.
        if (window.MellowTrafficModels) {
          trafficModels = window.MellowTrafficModels.create({ scene, camera });
          pendingTrafficModelEntries = cityTraffic.pool;
        }
        cityNav = MellowCity.createNavigation(cityWorld, {
          THREE,
          scene,
          onToast: msg => showEventToast(msg, 'bg-sky-400'),
          requestPicker: () => openCityPicker()
        });
        if (cityWorld.map && MellowCity.createRealWorld) {
          realWorld = MellowCity.createRealWorld(cityWorld, {
            THREE,
            scene,
            onPass: (poi, road) => (logbook ? logbook.stamp(poi.name, road) : null)
          });
          if (logbook) logbook.dispose();
          logbook = window.MellowLogbook ? window.MellowLogbook.create({
            mapId: cityWorld.map.name || currentBiomeKey,
            city: cityWorld.map.region === 'us' ? 'New York' : 'Lahore',
            places: cityWorld.network.pois.map(p => {
              const [x, z] = p.real || [p.x, p.z];
              return { name: p.name, road: p.edge && p.edge.name && p.edge.name !== 'Unnamed Road' ? p.edge.name : '', x, z };
            }),
            getPlayer: () => ({ x: state.x, z: state.z }),
            onGuide: name => guideToPlace(name),
            onChange: found => { if (realWorld && realWorld.setFound) realWorld.setFound(found); }
          }) : null;
        }
        cityMissions = MellowCity.createMissions(cityWorld, {
          THREE,
          scene,
          nav: cityNav,
          getPlayer: () => cityPlayer(),
          toast: (msg, color) => showEventToast(msg, color || 'bg-sky-400'),
          getVehicleKey: () => currentVehicleKey,
          createActor: () => (pedestrianSystem && pedestrianSystem.createActor ? pedestrianSystem.createActor() : null),
          addPkr: amount => {
            state.pkrBalance = Math.max(0, state.pkrBalance + amount);
            document.getElementById('hud-pkr').textContent = state.pkrBalance;
            savePlayerProgress();
          }
        });
      } catch (err) {
        console.error('[Mellow Miles city] Failed to build the city network', err);
        showEventToast('City network failed to build; see console.', 'bg-rose-500');
        cityBuildFailed = true;
        if (cityWorld) scene.remove(cityWorld.group);
        cityWorld = null;
        cityTraffic = null;
        cityNav = null;
        cityMissions = null;
      }
      return cityWorld;
    }

    // Rapier + its wasm (4.3 MB JS, ~1.7 MB gzip) is only needed once the player actually
    // drives, so it starts on the Start button instead of competing with the first city paint.
    function initCityPhysics() {
      if (cityPhysicsStarted || cityPhysicsReady || !cityWorld) return;
      cityPhysicsStarted = true;
      const physicsWorld = cityWorld;
      import('./city-physics.js').then(({ createCityPhysics }) =>
        createCityPhysics(physicsWorld.network)
      ).then(physics => {
        if (cityWorld !== physicsWorld) { physics.dispose(); return; }
        cityPhysics = physics;
        cityPhysicsReady = true;
        // streamed map tiles add and remove their building colliders as the car moves
        physicsWorld.onTileColliders = (added, removed) => {
          if (removed.length) physics.removeColliders(removed);
          if (added.length) physics.addColliders(added);
        };
      }).catch(error => {
        console.error('[Mellow Miles Rapier] City physics failed to initialize.', error);
      });
    }

    // Photographic PBR textures are an upgrade on top of the procedural surfaces. The shader
    // variants are prepared while the welcome screen is up (just 1×1 placeholder maps), but the
    // real photos only stream in after Start Driving, so no upload or shader compile lands on the
    // Start click — that burst used to freeze the game for seconds.
    function initCityMaterialController() {
      if (cityMaterials || !cityWorld || !window.MellowCityMaterials) return cityMaterials;
      const materialsWorld = cityWorld;
      const materials = window.MellowCityMaterials.create({ world: materialsWorld, renderer });
      if (cityWorld !== materialsWorld) return null;
      cityMaterials = materials;
      cityMaterials.setWeather(currentWeatherKey, renderer.toneMappingExposure);
      if (realWorld && realWorld.setNight) realWorld.setNight(currentWeatherKey === 'night' ? 0.7 : currentWeatherKey === 'golden' ? 0.14 : 0.08);
      materials.prepare();
      return materials;
    }

    function initCityMaterials() {
      const materials = initCityMaterialController();
      if (!materials) return;
      materials.start();
    }

    function cityPlayer() {
      return {
        x: state.x,
        y: state.y,
        z: state.z,
        yaw: state.yaw,
        vx: state.vx,
        vz: state.vz,
        speed: Math.hypot(state.vx, state.vz)
      };
    }

    function openCityPicker() {
      if (cityNav && isCityMode()) cityNav.openPicker(cityPlayer());
    }

    function setCityActive(active) {
      cityActive = active;
      if (cityWorld) cityWorld.setVisible(active);
      if (cityNav) cityNav.setEnabled(active);
      if (realWorld) realWorld.setEnabled(active);
      const placesChip = document.getElementById('btn-logbook');
      if (placesChip) placesChip.hidden = !(active && logbook && logbook.total);
      if (cityTraffic && !active) cityTraffic.hideClones();
      if (cityMissions) {
        if (!active) {
          cityMissions.abortSilently();
          document.getElementById('mission-label').textContent = 'Start Delivery Run';
          document.getElementById('mission-dist').classList.add('hidden');
        } else {
          cityMissions.refreshPill();
        }
      }
      if (active) {
        cityInitialTraffic = true;
        if (chunks.size) clearAllChunks();
        resetCarToRoad();
      }
    }

    function placeCarAtCitySpawn() {
      if (!cityWorld) return;
      const sp = cityWorld.map && cityWorld.map.spawn;
      const pose = sp ? cityWorld.resetPose(sp.x, sp.z, 0, sp.yaw) : cityWorld.resetPose(-4, 330, 0, 0);
      if (!pose) return;
      state.x = pose.x;
      state.z = pose.z;
      state.y = pose.y;
      state.lastGroundY = pose.y;
      state.yaw = pose.yaw;
      state.vx = 0;
      state.vz = 0;
      state.speed = 0;
      state.yawRate = 0;
      cityPrevPos.x = state.x;
      cityPrevPos.z = state.z;
      state.camSnap = true;
    }

    function updateChunks(carZ) {
      const wantCity = isCityBiome() && Boolean(ensureCityWorld());
      if (wantCity !== cityActive) setCityActive(wantCity);
      if (cityActive) return;
      const currentChunk = Math.floor(-carZ / CHUNK_LENGTH);
      const minChunk = currentChunk - CHUNKS_BEHIND;
      const maxChunk = currentChunk + CHUNKS_AHEAD;

      for (let c = minChunk; c <= maxChunk; c++) {
        if (!chunks.has(c)) {
          buildChunk(c);
        }
      }

      for (const [cIdx, chunk] of chunks) {
        if (cIdx < minChunk || cIdx > maxChunk) {
          scene.remove(chunk.group);
          chunks.delete(cIdx);
          for (let i = worldObstacles.length - 1; i >= 0; i--) {
            if (worldObstacles[i].chunkIndex === cIdx) {
              worldObstacles.splice(i, 1);
            }
          }
          for (let i = chaiZones.length - 1; i >= 0; i--) {
            if (chaiZones[i].chunkIndex === cIdx) chaiZones.splice(i, 1);
          }
          for (let i = speedCameras.length - 1; i >= 0; i--) {
            if (speedCameras[i].chunkIndex === cIdx) speedCameras.splice(i, 1);
          }
        }
      }
    }

    // =========================================================================
    // 8. AMBIENT TRAFFIC, ORANGE LINE METRO TRAIN & POLICE PURSUIT CRUISER
    // =========================================================================
    const ambientVehicles = [];
    let pedestrianSystem = null;

    function initAmbientTraffic() {
      const paintMats = [
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, metalness: 0.46, roughness: 0.28 }),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.3 }),
        new THREE.MeshStandardMaterial({ color: 0x9f1239, metalness: 0.5, roughness: 0.3 }),
        new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.4, roughness: 0.32 })
      ];
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x172b3b, metalness: 0.6, roughness: 0.18 });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.82 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.8, roughness: 0.22 });
      const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff1b8 });
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
      const truckPaint = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.28, roughness: 0.36 });
      const truckDecor = new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.32, roughness: 0.38 });
      const rickshawPaint = new THREE.MeshStandardMaterial({ color: 0x059669, metalness: 0.2, roughness: 0.42 });
      const rickshawCanopy = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.25, roughness: 0.38 });
      const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
      const trafficTypes = MellowVehicleSystems.trafficTypes;

      for (let i = 0; i < 18; i++) {
        const type = trafficTypes[(i * 7) % trafficTypes.length];
        const profile = MellowVehicleSystems.trafficProfiles[type];
        const isTruck = type === 'truck';
        const isRickshaw = type === 'rickshaw' || type === 'qingqi';
        const paintMat = isTruck
          ? truckPaint
          : (isRickshaw ? rickshawPaint : paintMats[(i * 3) % paintMats.length]);
        const g = new THREE.Group();
        const wheels = [];
        const addWheel = (x, z, radius) => {
          const wheel = new THREE.Group();
          wheel.position.set(x, radius, z);
          const tireWidth = type === 'motorcycle' ? 0.14 : 0.24;
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, tireWidth, 16), tireMat);
          tire.rotation.z = Math.PI / 2;
          wheel.add(tire);
          if (type !== 'motorcycle') {
            const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, tireWidth + 0.02, 12), rimMat);
            rim.rotation.z = Math.PI / 2;
            wheel.add(rim);
          }
          g.add(wheel);
          wheels.push(wheel);
        };
        const addBox = (width, height, length, x, y, z, material) => {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), material);
          mesh.position.set(x, y, z);
          g.add(mesh);
          return mesh;
        };
        const addPlate = (z, yaw) => {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.035), plateMat);
          plate.position.set(0, 0.54, z);
          plate.rotation.y = yaw;
          g.add(plate);
        };

        if (isTruck) {
          addBox(2.05, 1.48, 1.72, 0, 1.2, -1.55, truckPaint);
          addBox(1.62, 0.62, 0.08, 0, 1.52, -2.43, glassMat);
          addBox(2.22, 1.78, 3.6, 0, 1.22, 1.05, truckDecor);
          addBox(2.24, 0.18, 3.64, 0, 0.55, 1.05, rickshawCanopy);
          addBox(2.2, 0.2, 0.18, 0, 0.48, -2.48, rimMat);
          addBox(0.28, 0.18, 0.08, -0.7, 0.92, -2.45, headlightMat);
          addBox(0.28, 0.18, 0.08, 0.7, 0.92, -2.45, headlightMat);
          addBox(0.22, 0.28, 0.08, -0.86, 0.72, 2.87, tailMat);
          addBox(0.22, 0.28, 0.08, 0.86, 0.72, 2.87, tailMat);
          addWheel(-1.05, -1.55, 0.48);
          addWheel(1.05, -1.55, 0.48);
          addWheel(-1.05, 1.25, 0.48);
          addWheel(1.05, 1.25, 0.48);
          addWheel(-1.05, 2.05, 0.48);
          addWheel(1.05, 2.05, 0.48);
          addPlate(-2.51, Math.PI);
          addPlate(2.96, 0);
        } else if (type === 'rickshaw') {
          addBox(1.45, 0.54, 2.45, 0, 0.56, 0.15, rickshawPaint);
          addBox(1.48, 0.78, 2.18, 0, 1.12, 0.24, glassMat);
          addBox(1.62, 0.13, 2.34, 0, 1.57, 0.24, rickshawCanopy);
          addBox(1.12, 0.67, 0.14, 0, 1.12, -1.0, glassMat);
          addBox(1.24, 0.34, 0.14, 0, 0.7, -1.13, rickshawCanopy);
          const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), headlightMat);
          lamp.position.set(0, 0.82, -1.24);
          g.add(lamp);
          addWheel(0, -1.12, 0.34);
          addWheel(-0.72, 0.95, 0.34);
          addWheel(0.72, 0.95, 0.34);
          addPlate(-1.23, Math.PI);
          addPlate(1.4, 0);
        } else if (type === 'qingqi') {
          addBox(1.76, 0.48, 3.1, 0, 0.55, 0.15, rickshawPaint);
          addBox(1.74, 0.82, 2.45, 0, 1.16, 0.35, glassMat);
          addBox(1.86, 0.14, 2.62, 0, 1.64, 0.35, rickshawCanopy);
          addBox(1.55, 0.66, 0.14, 0, 1.15, -1.15, glassMat);
          addBox(1.68, 0.3, 0.16, 0, 0.64, -1.43, rickshawCanopy);
          addBox(1.6, 0.42, 0.48, 0, 0.93, 1.58, truckDecor);
          addWheel(0, -1.47, 0.35);
          addWheel(-0.78, 1.05, 0.35);
          addWheel(0.78, 1.05, 0.35);
          addPlate(-1.57, Math.PI);
          addPlate(1.72, 0);
        } else if (type === 'motorcycle') {
          addWheel(0, -0.95, profile.wheelRadius);
          addWheel(0, 0.92, profile.wheelRadius);
          addBox(0.34, 0.42, 0.72, 0, 0.83, -0.02, paintMat);
          addBox(0.3, 0.2, 0.75, 0, 0.7, 0.53, tireMat);
          addBox(0.3, 0.15, 0.42, 0, 0.96, -0.32, paintMat);
          addBox(0.28, 0.25, 0.1, 0, 1.03, -0.92, rimMat);
          addBox(0.7, 0.055, 0.06, 0, 1.14, -0.77, rimMat);
          addBox(0.1, 0.08, 0.09, 0, 1.05, -0.98, headlightMat);
        } else if (type === 'bus' || type === 'minibus') {
          const isBus = type === 'bus';
          const width = isBus ? 2.42 : 2.16;
          const length = isBus ? 7.1 : 5.2;
          const height = isBus ? 2.62 : 2.12;
          addBox(width, height, length, 0, height * 0.5 + 0.28, 0, paintMat);
          addBox(width * 0.82, 0.62, 0.08, 0, height + 0.25, -length * 0.5 - 0.01, glassMat);
          addBox(width * 0.86, 0.2, length * 0.94, 0, height + 0.76, 0, truckDecor);
          const windowCount = isBus ? 6 : 4;
          for (let window = 0; window < windowCount; window++) {
            const z = -length * 0.34 + window * (length * 0.68 / (windowCount - 1));
            addBox(0.055, 0.7, length * 0.68 / windowCount, -width * 0.5 - 0.01, height * 0.67, z, glassMat);
            addBox(0.055, 0.7, length * 0.68 / windowCount, width * 0.5 + 0.01, height * 0.67, z, glassMat);
          }
          addBox(0.34, 0.16, 0.07, -width * 0.34, 0.88, -length * 0.5 - 0.04, headlightMat);
          addBox(0.34, 0.16, 0.07, width * 0.34, 0.88, -length * 0.5 - 0.04, headlightMat);
          addWheel(-width * 0.43, -length * 0.31, profile.wheelRadius);
          addWheel(width * 0.43, -length * 0.31, profile.wheelRadius);
          addWheel(-width * 0.43, length * 0.3, profile.wheelRadius);
          addWheel(width * 0.43, length * 0.3, profile.wheelRadius);
          if (isBus) {
            addWheel(-width * 0.43, length * 0.42, profile.wheelRadius);
            addWheel(width * 0.43, length * 0.42, profile.wheelRadius);
          }
          addPlate(-length * 0.5 - 0.05, Math.PI);
          addPlate(length * 0.5 + 0.05, 0);
        } else if (type === 'deliveryVan') {
          addBox(1.98, 1.72, 4.65, 0, 1.15, 0.08, paintMat);
          addBox(1.48, 0.58, 0.08, 0, 1.43, -2.28, glassMat);
          addBox(1.98, 0.08, 4.55, 0, 2.04, 0.08, rimMat);
          addWheel(-0.92, -1.42, profile.wheelRadius);
          addWheel(0.92, -1.42, profile.wheelRadius);
          addWheel(-0.92, 1.42, profile.wheelRadius);
          addWheel(0.92, 1.42, profile.wheelRadius);
          addPlate(-2.36, Math.PI);
          addPlate(2.42, 0);
        } else if (type === 'pickup') {
          addBox(2.02, 0.68, 2.4, 0, 0.84, -0.74, paintMat);
          addBox(1.58, 0.56, 1.08, 0, 1.4, -0.86, glassMat);
          addBox(1.72, 0.28, 1.64, 0, 0.86, 1.32, truckDecor);
          addBox(2.05, 0.12, 1.68, 0, 0.58, 1.32, rimMat);
          addWheel(-0.98, -1.35, profile.wheelRadius);
          addWheel(0.98, -1.35, profile.wheelRadius);
          addWheel(-0.98, 1.35, profile.wheelRadius);
          addWheel(0.98, 1.35, profile.wheelRadius);
          addPlate(-2.0, Math.PI);
          addPlate(2.02, 0);
        } else {
          const isHatchback = type === 'hatchback';
          const bodyLength = isHatchback ? 3.6 : 4.12;
          const cabinLength = isHatchback ? 2.05 : 2.15;
          addBox(1.9, 0.54, bodyLength, 0, 0.62, 0, paintMat);
          addBox(isHatchback ? 1.56 : 1.5, isHatchback ? 0.76 : 0.62, cabinLength, 0, isHatchback ? 1.16 : 1.13, 0.05, glassMat);
          addBox(1.78, 0.18, 1.05, 0, 0.91, -1.44, paintMat);
          addBox(1.34, 0.4, 0.07, 0, 1.15, -1.05, glassMat).rotation.x = -0.22;
          addBox(1.34, 0.4, 0.07, 0, 1.15, isHatchback ? 1.12 : 1.13, glassMat).rotation.x = 0.22;
          addBox(1.92, 0.15, 0.16, 0, 0.42, -2.12, rimMat);
          addBox(1.92, 0.15, 0.16, 0, 0.42, 2.12, rimMat);
          addBox(0.36, 0.12, 0.08, -0.64, 0.76, -2.1, headlightMat);
          addBox(0.36, 0.12, 0.08, 0.64, 0.76, -2.1, headlightMat);
          addBox(0.34, 0.15, 0.08, -0.65, 0.73, 2.1, tailMat);
          addBox(0.34, 0.15, 0.08, 0.65, 0.73, 2.1, tailMat);
          addWheel(-0.96, -1.35, profile.wheelRadius);
          addWheel(0.96, -1.35, profile.wheelRadius);
          addWheel(-0.96, 1.35, profile.wheelRadius);
          addWheel(0.96, 1.35, profile.wheelRadius);
          addPlate(-2.17, Math.PI);
          addPlate(2.17, 0);
        }

        g.traverse(node => {
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });
        scene.add(g);
        const laneDir = i % 2 === 0 ? 1 : -1;
        ambientVehicles.push({
          mesh: g,
          wheels,
          type,
          relZ: -34 - i * 27,
          speed: profile.cruise * (0.82 + (i % 6) * 0.035),
          baseSpeed: profile.cruise * (0.82 + (i % 6) * 0.035),
          laneDir,
          laneShift: 0,
          radius: profile.radius,
          worldX: 0,
          worldZ: -34 - i * 27,
          velocityX: 0,
          velocityZ: laneDir === 1 ? -profile.cruise : profile.cruise
        });
      }
    }
    initAmbientTraffic();

    const trafficSignalGroup = new THREE.Group();
    const trafficSignalHeads = [];
    let activeTrafficSignalZ = null;
    let activeTrafficSignalPhase = 0;
    const signalPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.55, roughness: 0.45 });
    const signalHousingMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65 });

    [-1, 1].forEach(laneDir => {
      const head = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.8, 8), signalPoleMat);
      pole.position.y = 1.9;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.43, 1.05, 0.34), signalHousingMat);
      housing.position.y = 4.25;
      head.add(pole, housing);
      const lamps = [
        { color: 0xff3030, y: 4.58 },
        { color: 0xffbf32, y: 4.25 },
        { color: 0x22c55e, y: 3.92 }
      ].map(lamp => {
        const material = new THREE.MeshBasicMaterial({ color: 0x252525 });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), material);
        bulb.position.set(0, lamp.y, laneDir === 1 ? -0.19 : 0.19);
        bulb.userData.signalColor = lamp.color;
        head.add(bulb);
        return bulb;
      });
      head.position.x = laneDir * (getRoadWidth() * 0.5 + 0.58);
      trafficSignalGroup.add(head);
      trafficSignalHeads.push({ laneDir, lamps, group: head });
    });
    trafficSignalGroup.visible = false;
    scene.add(trafficSignalGroup);

    function updateTrafficSignals(now) {
      const routeType = BIOMES[currentBiomeKey].lahoreType;
      const enabled = Boolean(routeType) && routeType !== 'ring' && routeType !== 'wagah' && !settings.freeDrive;
      trafficSignalGroup.visible = enabled;
      activeTrafficSignalZ = null;
      if (!enabled) return;

      const crossingNumber = Math.ceil((-state.z - 85) / 240);
      activeTrafficSignalZ = -90 - crossingNumber * 240;
      const road = getRoadCenterAtZ(activeTrafficSignalZ);
      const tangent = getRoadTangentAtZ(activeTrafficSignalZ);
      trafficSignalGroup.position.set(road.x, road.y, activeTrafficSignalZ);
      trafficSignalGroup.rotation.y = tangent.yaw;
      activeTrafficSignalPhase = (now / 1000) % 24;

      trafficSignalHeads.forEach(head => {
        head.group.position.x = head.laneDir * (getRoadWidth() * 0.5 + 0.58);
        const stateName = MellowVehicleSystems.getSignalState(head.laneDir, activeTrafficSignalPhase);
        const activeColor = stateName === 'red' ? 0xff3030 : stateName === 'amber' ? 0xffbf32 : 0x22c55e;
        head.lamps.forEach(lamp => {
          lamp.material.color.setHex(lamp.userData.signalColor === activeColor ? activeColor : 0x252525);
        });
      });
    }

    // Animated Orange Line Metro Train
    const orangeTrainGroup = new THREE.Group();
    const trainBody = new THREE.Mesh(
      new THREE.BoxGeometry(3.1, 2.6, 26),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 })
    );
    const trainOrangeBand = new THREE.Mesh(
      new THREE.BoxGeometry(3.18, 0.9, 26.1),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35 })
    );
    const trainHeadLight = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.35, 0.2),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    trainHeadLight.position.set(0, -0.4, -13.05);
    orangeTrainGroup.add(trainBody, trainOrangeBand, trainHeadLight);
    orangeTrainGroup.visible = false;
    scene.add(orangeTrainGroup);
    let orangeTrainRelZ = -180;

    // Police Pursuit Cruiser
    const policeGroup = new THREE.Group();
    const polBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.95, 0.62, 4.2),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 })
    );
    polBody.position.y = 0.56;
    const polWhite = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.32, 2.2),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 })
    );
    polWhite.position.y = 0.6;
    const sirenRedMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
    const sirenBlueMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const sirenRed = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.22), sirenRedMat);
    sirenRed.position.set(-0.35, 1.18, 0);
    const sirenBlue = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.22), sirenBlueMat);
    sirenBlue.position.set(0.35, 1.18, 0);
    policeGroup.add(polBody, polWhite, sirenRed, sirenBlue);
    policeGroup.visible = false;
    scene.add(policeGroup);

    // =========================================================================
    // 9. VEHICLE & WORLD SIMULATION STATE
    // =========================================================================
    const state = {
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vz: 0,
      speed: 0,
      yaw: 0,
      yawRate: 0,
      pitch: 0,
      roll: 0,
      steerAngle: 0,
      distanceMeters: 0,
      cruiseControl: false,
      cruiseTargetSpeed: 24,
      isOffRoad: false,
      isDrifting: false,
      driftScore: 0,
      slipAngle: 0,
      currentGear: 1,
      shiftDelay: 0,
      engineRpmNorm: 0.15,
      lastGroundY: 0,
      suspOffsetY: 0,
      suspVelY: 0,
      nitroCharge: 1.0,
      isNitroActive: false,
      chaiCount: 0,
      pursuitTimer: 0,
      policeZ: 40,
      ttStartTime: 0,
      ttStartDist: 0,
      ttBestTime: null,
      pkrBalance: 0,
      missionActive: false,
      missionTitle: '',
      missionTargetZ: 0,
      missionReward: 0,
      hornYieldTimer: 0,
      scrapeTimer: 0,
      cityHornTimer: 0,
      vehicleDamage: 0,
      impactCooldown: 0
    };

    // 3D Glowing Delivery Checkpoint Beacon Ring
    const missionBeaconGroup = new THREE.Group();
    const missionRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.2, 0.25, 10, 28),
      new THREE.MeshBasicMaterial({ color: 0x34d399 })
    );
    missionRing.rotation.x = Math.PI / 2;
    missionRing.position.y = 0.35;
    const missionPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 3.8, 18, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.2, side: THREE.DoubleSide })
    );
    missionPillar.position.y = 9;
    missionBeaconGroup.add(missionRing, missionPillar);
    missionBeaconGroup.visible = false;
    scene.add(missionBeaconGroup);

    const LAHORE_MISSIONS = [
      { title: 'Gawalmandi Nihari → Badshahi Mosque', dist: 650, reward: 500 },
      { title: 'Liberty Chowk → Gaddafi Stadium', dist: 720, reward: 650 },
      { title: 'Thokar Niaz Baig → FC College Bridge', dist: 850, reward: 800 },
      { title: 'Allama Iqbal Airport → DHA Phase 5', dist: 950, reward: 950 },
      { title: 'Jallo Park → Wagah Parade Gate', dist: 900, reward: 900 }
    ];

    function completeDeliveryMission() {
      state.missionActive = false;
      missionBeaconGroup.visible = false;
      state.pkrBalance += state.missionReward;
      document.getElementById('hud-pkr').textContent = state.pkrBalance;
      document.getElementById('mission-label').textContent = 'Start Delivery Run';
      document.getElementById('mission-dist').classList.add('hidden');
      savePlayerProgress();
      showEventToast(`Delivered! +PKR ${state.missionReward} Earned!`, 'bg-emerald-400');
    }

    function startDeliveryMission() {
      if (isCityMode() && cityMissions) {
        cityMissions.openBoard();
        return;
      }
      const pick = LAHORE_MISSIONS[Math.floor(Math.random() * LAHORE_MISSIONS.length)];
      state.missionActive = true;
      state.missionTitle = pick.title;
      state.missionReward = pick.reward;
      state.missionTargetZ = state.z - pick.dist;

      const destRc = getRoadCenterAtZ(state.missionTargetZ);
      missionBeaconGroup.position.set(destRc.x, destRc.y, state.missionTargetZ);
      missionBeaconGroup.visible = true;

      document.getElementById('mission-label').textContent = pick.title;
      document.getElementById('mission-dist').classList.remove('hidden');
      showEventToast(`New Run: ${pick.title} (+PKR ${pick.reward})`, 'bg-emerald-400');
    }

    function updateMissionState(dt) {
      if (isCityMode() && cityMissions) return; // city missions run from updateCityTraffic
      if (!state.missionActive) return;
      if (isCityMode() && cityNav) {
        if (!cityNav.destination) {
          state.missionActive = false;
          document.getElementById('mission-label').textContent = 'Start Delivery Run';
          document.getElementById('mission-dist').classList.add('hidden');
          return;
        }
        document.getElementById('mission-dist').textContent = Math.round(cityNav.remaining()) + 'm';
        return;
      }
      missionRing.rotation.z += dt * 1.8;
      const distLeft = Math.max(0, Math.round(state.z - state.missionTargetZ));
      document.getElementById('mission-dist').textContent = distLeft + 'm';

      const destRc = getRoadCenterAtZ(state.missionTargetZ);
      if (Math.hypot(state.x - destRc.x, state.z - state.missionTargetZ) < 11) {
        state.missionActive = false;
        missionBeaconGroup.visible = false;
        state.pkrBalance += state.missionReward;
        document.getElementById('hud-pkr').textContent = state.pkrBalance;
        document.getElementById('mission-label').textContent = 'Start Delivery Run';
        document.getElementById('mission-dist').classList.add('hidden');
        savePlayerProgress();
        showEventToast(`Delivered! +PKR ${state.missionReward} Earned!`, 'bg-emerald-400');
      }
    }

    function registerVehicleImpact(impactSpeed) {
      if (impactSpeed < 3.5 || state.impactCooldown > 0) return;
      const damage = THREE.MathUtils.clamp((impactSpeed - 3.5) / 42, 0, 0.2);
      state.vehicleDamage = Math.min(0.85, state.vehicleDamage + damage);
      state.impactCooldown = 0.85;
      audio.collision(impactSpeed / 24);
      if (isCityMode() && cityMissions) cityMissions.onImpact(impactSpeed);
      const damagePct = Math.round(state.vehicleDamage * 100);
      document.getElementById('vehicle-damage-label').textContent =
        `Damage: ${damagePct}% · repair to restore performance`;
      showEventToast(`Collision impact · vehicle damage ${damagePct}%`, 'bg-rose-500');
    }

    function repairVehicle() {
      state.vehicleDamage = 0;
      document.getElementById('vehicle-damage-label').textContent =
        'Damage: 0% · restore vehicle performance';
      showEventToast('Vehicle repaired · performance restored', 'bg-emerald-400');
    }

    function resolveCircleHit(ox, oz, obsRadius, restitution = 0.25, otherVx = 0, otherVz = 0) {
      const carRadius = currentVehicleKey === 'truck' ? 1.55
        : currentVehicleKey === 'motorcycle' ? 0.62
          : currentVehicleKey === 'rickshaw' ? 0.95 : 1.18;
      const minDist = carRadius + obsRadius;
      const dx = state.x - ox;
      const dz = state.z - oz;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 0.0001) {
        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;
        state.x += nx * overlap;
        state.z += nz * overlap;

        const relativeVx = state.vx - otherVx;
        const relativeVz = state.vz - otherVz;
        const vn = relativeVx * nx + relativeVz * nz;
        if (vn < 0) {
          registerVehicleImpact(Math.abs(vn));
          state.vx -= (1 + restitution) * vn * nx;
          state.vz -= (1 + restitution) * vn * nz;
          state.vx *= 0.85;
          state.vz *= 0.85;
        }
      }
    }

    function resolveWorldCollisions(dt = 1 / 60, forwardSpeed = 0, prevX = state.x, prevZ = state.z) {
      if (!settings.collisionsEnabled || settings.freeDrive) return;

      if (isCityMode()) {
        if (cityPhysicsReady && cityPhysics) {
          const dims = currentVehicleKey === 'truck'
            ? { width: 2.3, length: 6.3, height: 1.8 }
            : currentVehicleKey === 'motorcycle'
              ? { width: 0.72, length: 2.1, height: 1.2 }
              : currentVehicleKey === 'rickshaw'
                ? { width: 1.5, length: 3.1, height: 1.6 }
                : { width: 1.9, length: 4.8, height: 1.4 };
          const result = cityPhysics.syncAndStep({
            prevX, prevZ,
            x: state.x, y: state.y, z: state.z, yaw: state.yaw,
            vx: state.vx, vz: state.vz,
            ...dims
          });
          state.x = result.x;
          state.z = result.z;
          state.vx = result.vx;
          state.vz = result.vz;
          const strongestImpact = (result.contacts || []).reduce(
            (best, contact) => Math.max(best, contact.impactSpeed),
            0
          );
          const scrapeContact = (result.contacts || []).some(contact =>
            contact.impactSpeed > 0.35 && contact.impactSpeed < 3 &&
            (contact.tag === 'median' || contact.tag === 'pole' || contact.tag === 'building')
          );
          if (scrapeContact) state.scrapeTimer = 0.18;
          if (strongestImpact > 3) {
            registerVehicleImpact(Math.min(24, strongestImpact * 0.9));
          }
          cityPhysics.syncTraffic(cityTraffic ? cityTraffic.pool : [], state.x, state.z);
          return;
        }

        const carRadius = currentVehicleKey === 'truck' ? 1.55
          : currentVehicleKey === 'motorcycle' ? 0.62
            : currentVehicleKey === 'rickshaw' ? 0.95 : 1.18;
        const contacts = cityWorld.collide(state.x, state.z, state.y, carRadius);
        for (let i = 0; i < contacts.length; i++) {
          const c = contacts[i];
          state.x += c.nx * c.depth;
          state.z += c.nz * c.depth;
          const vn = state.vx * c.nx + state.vz * c.nz;
          if (vn < 0) {
            registerVehicleImpact(Math.abs(vn));
            const restitution = c.tag === 'median' ? 0.1 : 0.22;
            state.vx -= (1 + restitution) * vn * c.nx;
            state.vz -= (1 + restitution) * vn * c.nz;
            state.vx *= 0.9;
            state.vz *= 0.9;
          }
        }
        if (settings.trafficEnabled && cityTraffic) {
          const pool = cityTraffic.pool;
          for (let i = 0; i < pool.length; i++) {
            const av = pool[i];
            if (!av.active || Math.abs(av.y - state.y) > 2.5) continue;
            resolveCircleHit(av.worldX, av.worldZ, av.radius, 0.35, av.velocityX, av.velocityZ);
          }
        }
        return;
      }

      for (let i = 0; i < worldObstacles.length; i++) {
        const ob = worldObstacles[i];
        if (Math.abs(ob.z - state.z) > 18) continue;
        resolveCircleHit(ob.x, ob.z, ob.radius, 0.22);
      }

      if (BIOMES[currentBiomeKey].lahoreType && settings.trafficEnabled) {
        for (let i = 0; i < ambientVehicles.length; i++) {
          const av = ambientVehicles[i];
          if (!av.mesh.visible) continue;
          resolveCircleHit(av.worldX, av.worldZ, av.radius, 0.35, av.velocityX, av.velocityZ);
        }
      }
    }

    function updatePhysics(dt) {
      const veh = VEHICLES[currentVehicleKey] || VEHICLES.coupe;
      state.impactCooldown = Math.max(0, state.impactCooldown - dt);
      state.scrapeTimer = Math.max(0, state.scrapeTimer - dt);
      state.cityHornTimer = Math.max(0, state.cityHornTimer - dt);

      // Nitro Boost (NOS)
      if (keys.nitro && state.nitroCharge > 0.04 && (keys.forward || state.speed > 5)) {
        state.isNitroActive = true;
        state.nitroCharge = Math.max(0, state.nitroCharge - dt * 0.32);
      } else {
        state.isNitroActive = false;
        state.nitroCharge = Math.min(1.0, state.nitroCharge + dt * 0.14);
      }

      const nitroMult = state.isNitroActive ? 1.24 : 1.0;
      const damageSpeedFactor = 1 - state.vehicleDamage * 0.4;
      const massHandlingFactor = THREE.MathUtils.clamp(1 / Math.sqrt(veh.mass), 0.72, 1.2);
      const maxSpeed = veh.maxSpeed * nitroMult * damageSpeedFactor;
      const reverseMax = veh.reverseMax;
      const realLong = settings.realisticDriving ? (REALISTIC_LONG[currentVehicleKey] || REALISTIC_LONG.coupe) : null;
      const forwardSpeed0 = state.vx * -Math.sin(state.yaw) + state.vz * -Math.cos(state.yaw);
      const engineAccel = realLong
        ? realLong.acc * (1 - state.vehicleDamage * 0.52) * (state.isNitroActive ? 1.35 : 1.0)
        : veh.accel * massHandlingFactor * (1 - state.vehicleDamage * 0.52) * (state.isNitroActive ? 1.55 : 1.0);
      // Brake pedal (S / Down): bites in ~0.05 s, a light tap slows gently (comfortable for
      // passengers), and holding it reaches full braking within 0.35 s. Space is the emergency
      // stop. Tuned above real ABS figures so the car stops where the player expects
      // (100 km/h -> 0 in about 30 m with S, about 21 m with Space).
      const pedalDown = (keys.backward && forwardSpeed0 > 0.8) || keys.brake;
      state.brakeHold = pedalDown ? (state.brakeHold || 0) + dt : 0;
      const brakeBite = Math.min(1, state.brakeHold / 0.05);
      const brakeFirm = THREE.MathUtils.lerp(0.45, 1.0, Math.min(1, state.brakeHold / 0.35));
      const brakeDecel = realLong
        ? realLong.brake * 1.25 * brakeFirm * brakeBite * (1 - state.vehicleDamage * 0.28)
        : 34.0 * massHandlingFactor * (1 - state.vehicleDamage * 0.28);
      const emergencyBrake = realLong ? realLong.brake * 1.5 * brakeBite * (1 - state.vehicleDamage * 0.28) : brakeDecel * 1.15;
      const rollingDrag = 0.16;
      const offRoadDrag = settings.freeDrive ? 0.02 : veh.offRoadDrag;

      const forwardX = -Math.sin(state.yaw);
      const forwardZ = -Math.cos(state.yaw);
      const rightX = Math.cos(state.yaw);
      const rightZ = -Math.sin(state.yaw);

      let forwardSpeed = state.vx * forwardX + state.vz * forwardZ;
      let lateralSpeed = state.vx * rightX + state.vz * rightZ;

      if (keys.forward || keys.backward || keys.brake) {
        if (state.cruiseControl && (keys.backward || keys.brake)) {
          setCruiseControl(false);
        }
      }

      let effectiveThrottle = 0;
      if (keys.forward) {
        effectiveThrottle = 1;
      } else if (keys.backward) {
        effectiveThrottle = -1;
      } else if (state.cruiseControl) {
        const diff = state.cruiseTargetSpeed - forwardSpeed;
        effectiveThrottle = THREE.MathUtils.clamp(diff * 0.25, -0.4, 0.85);
      }

      // Multi-gear transmission
      const gearCount = currentVehicleKey === 'ev_supercar' ? 1 : 5;
      const gearStep = veh.maxSpeed / gearCount;
      const targetGear = forwardSpeed < 0.2
        ? 1
        : Math.min(gearCount, Math.max(1, Math.floor(Math.abs(forwardSpeed) / gearStep) + 1));

      if (forwardSpeed >= -0.4 && targetGear !== state.currentGear) {
        if (targetGear > state.currentGear) {
          backfireTimer = 0.22;
        }
        state.shiftDelay = 0.14;
        state.currentGear = targetGear;
      }
      if (state.shiftDelay > 0) {
        state.shiftDelay = Math.max(0, state.shiftDelay - dt);
      }
      if (backfireTimer > 0) {
        backfireTimer = Math.max(0, backfireTimer - dt);
      }

      const gearMinSpeed = (state.currentGear - 1) * gearStep;
      const rpmInGear = THREE.MathUtils.clamp((Math.abs(forwardSpeed) - gearMinSpeed) / gearStep, 0.12, 1.0);
      state.engineRpmNorm = THREE.MathUtils.lerp(state.engineRpmNorm, rpmInGear, Math.min(1, dt * 10));

      const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
      const wantsDrift = (keys.drift || (!realLong && keys.brake && Math.abs(steerInput) > 0)) && Math.abs(forwardSpeed) > 10;

      // Longitudinal acceleration / braking
      let longAccel = 0;
      if (effectiveThrottle > 0) {
        const shiftFactor = state.shiftDelay > 0 ? 0.2 : 1.0;
        const torqueCurve = 0.72 + 0.35 * Math.sin(state.engineRpmNorm * Math.PI);
        if (forwardSpeed < maxSpeed) {
          longAccel = effectiveThrottle * engineAccel * shiftFactor * torqueCurve;
        }
      } else if (effectiveThrottle < 0) {
        if (forwardSpeed > 0.8) {
          longAccel = -brakeDecel;
        } else if (forwardSpeed > -reverseMax) {
          longAccel = effectiveThrottle * engineAccel * 0.65;
        }
      }

      if (keys.brake && !wantsDrift) {
        if (Math.abs(forwardSpeed) > 0.3) {
          longAccel -= Math.sign(forwardSpeed) * emergencyBrake;
        } else {
          forwardSpeed = 0;
        }
      }

      if (realLong) {
        // Rolling resistance + aerodynamic drag + engine braking (stronger regen on the EV)
        const off = (state.isOffRoad ? offRoadDrag : 0) + (wantsDrift ? 0.28 : 0);
        // Lifting off the throttle slows the car noticeably (engine braking; stronger regen on the EV)
        const coast = 0.15 + 0.00038 * forwardSpeed * forwardSpeed
          + (effectiveThrottle === 0 ? (currentVehicleKey === 'ev_supercar' ? 2.2 : 1.5) : 0);
        const before = forwardSpeed;
        forwardSpeed += (longAccel - Math.sign(forwardSpeed) * coast - forwardSpeed * off) * dt;
        // Resistance alone never reverses the car
        if (longAccel === 0 && Math.sign(forwardSpeed) !== Math.sign(before)) forwardSpeed = 0;
      } else {
        const activeDrag = rollingDrag + (state.isOffRoad ? offRoadDrag : 0) + (wantsDrift ? 0.28 : 0);
        forwardSpeed += (longAccel - forwardSpeed * activeDrag) * dt;
      }
      forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -reverseMax, maxSpeed);

      // Speed-sensitive steering & yaw inertia. Bicycle model: yaw rate = v·tan(δ)/wheelbase, so
      // at walking pace the car turns on a ~4.5 m radius (tight U-turns and junction turns),
      // and at speed the tyre grip limit takes over.
      const speedNorm = Math.min(Math.abs(forwardSpeed) / 28, 1.0);
      const maxSteerAngle = THREE.MathUtils.lerp(0.58, 0.14, speedNorm);
      const targetSteerAngle = steerInput * maxSteerAngle;
      // Keys turn the wheel at a hand's pace (quicker back to centre), so a tap is a small
      // correction and a hold sweeps into the turn, instead of the wheel snapping to full lock
      const returning = Math.abs(targetSteerAngle) < Math.abs(state.steerAngle) - 1e-4
        || Math.sign(targetSteerAngle) !== Math.sign(state.steerAngle);
      const steerRate = (returning ? 4.4 : 2.7) * THREE.MathUtils.lerp(1, 0.6, speedNorm);
      const steerStep = THREE.MathUtils.clamp(targetSteerAngle - state.steerAngle, -steerRate * dt, steerRate * dt);
      state.steerAngle += steerStep;

      const dirSign = forwardSpeed >= -0.1 ? 1 : -1;
      const handling = veh.turnSpeed / 2.35;   // per-vehicle agility (trucks and rickshaws turn wider)
      const WHEELBASE = 2.7;
      let targetYawRate = Math.abs(forwardSpeed) * Math.tan(state.steerAngle) / WHEELBASE * handling * dirSign * (wantsDrift ? 1.32 : 1.0);
      if (!wantsDrift && Math.abs(forwardSpeed) > 2) {
        // Tyre grip limit: lateral acceleration v·ω cannot exceed the grip (understeer beyond it)
        const lat = realLong ? realLong.lat : 12;
        const gripLimit = lat * (currentWeatherKey === 'rain' ? 0.72 : 1) * (state.isOffRoad ? 0.6 : 1);
        const maxYaw = gripLimit / Math.abs(forwardSpeed);
        targetYawRate = THREE.MathUtils.clamp(targetYawRate, -maxYaw, maxYaw);
      }
      state.yawRate = THREE.MathUtils.lerp(state.yawRate, targetYawRate, Math.min(1, dt * (wantsDrift ? 5.5 : 10)));
      state.yaw += state.yawRate * dt;
      // Lateral tire grip (natural drift slip — extra slick during Monsoon rain)
      const rainGripMult = currentWeatherKey === 'rain' ? 0.72 : 1.0;
      const activeGrip = (wantsDrift ? veh.driftGrip : (state.isOffRoad ? veh.grip * 0.58 : veh.grip)) *
        rainGripMult * (1 - state.vehicleDamage * 0.28);
      lateralSpeed = THREE.MathUtils.lerp(lateralSpeed, 0, Math.min(1, dt * activeGrip));
      if (wantsDrift && Math.abs(steerInput) > 0) {
        lateralSpeed -= steerInput * Math.abs(forwardSpeed) * 0.22 * dt;
      }

      const newForwardX = -Math.sin(state.yaw);
      const newForwardZ = -Math.cos(state.yaw);
      const newRightX = Math.cos(state.yaw);
      const newRightZ = -Math.sin(state.yaw);

      state.vx = newForwardX * forwardSpeed + newRightX * lateralSpeed;
      state.vz = newForwardZ * forwardSpeed + newRightZ * lateralSpeed;

      const prevX = state.x;
      const prevZ = state.z;
      state.x += state.vx * dt;
      state.z += state.vz * dt;

      resolveWorldCollisions(dt, forwardSpeed, prevX, prevZ);

      const totalSpeed = Math.hypot(state.vx, state.vz);
      state.speed = forwardSpeed;
      state.distanceMeters += totalSpeed * dt;

      // Ground height & suspension
      let targetGroundY;
      let roadSlopePitch;
      if (isCityMode()) {
        // City network: height-aware surface query (flyovers, underpass, bridges, kerbs)
        const surf = cityWorld.surfaceAt(state.x, state.z, state.y);
        state.isOffRoad = !surf.onRoad;
        targetGroundY = surf.y;
        if (targetGroundY < state.y - 0.6) {
          state.fallVel = (state.fallVel || 0) + 22 * dt;
          targetGroundY = Math.max(targetGroundY, state.y - state.fallVel * dt);
        } else {
          state.fallVel = 0;
        }
        const ahead = cityWorld.surfaceAt(state.x + newForwardX * 4, state.z + newForwardZ * 4, state.y + 0.6);
        roadSlopePitch = Math.abs(ahead.y - surf.y) < 2 ? Math.atan2(ahead.y - surf.y, 4) : 0;
        if (surf.surface === 'water' && state.y < -1.4) {
          showEventToast('Splash! Into the Lahore Canal. Recovered to the nearest road.', 'bg-sky-400');
          resetCarToRoad();
          targetGroundY = state.y;
        }
      } else {
        const roadCenter = getRoadCenterAtZ(state.z);
        const roadTang = getRoadTangentAtZ(state.z);
        const perpX = roadTang.tz;
        const perpZ = -roadTang.tx;
        const lateralDist = Math.abs((state.x - roadCenter.x) * perpX + (state.z - roadCenter.z) * perpZ);
        state.isOffRoad = settings.freeDrive ? false : lateralDist > getShoulderWidth() * 0.5;
        targetGroundY = settings.freeDrive
          ? 0
          : (state.isOffRoad ? getTerrainHeightAt(state.x, state.z) : roadCenter.y);
        const lookAheadCenter = getRoadCenterAtZ(state.z - 4.0);
        roadSlopePitch = settings.freeDrive ? 0 : Math.atan2(lookAheadCenter.y - roadCenter.y, 4.0);
      }
      const groundDelta = targetGroundY - state.lastGroundY;
      state.lastGroundY = targetGroundY;

      state.suspVelY += (-groundDelta * 14 - state.suspOffsetY * 65 - state.suspVelY * 11) * dt;
      state.suspOffsetY = THREE.MathUtils.clamp(state.suspOffsetY + state.suspVelY * dt, -0.22, 0.22);
      state.y = targetGroundY;

      const weightTransferPitch = THREE.MathUtils.clamp(-longAccel * 0.0018, -0.055, 0.055);
      const targetPitch = roadSlopePitch + weightTransferPitch + state.suspOffsetY * 0.14;
      state.pitch = THREE.MathUtils.lerp(state.pitch, targetPitch, Math.min(1, dt * 8));

      const lateralG = state.yawRate * forwardSpeed;
      const targetRoll = THREE.MathUtils.clamp(-lateralG * 0.0042, -0.14, 0.14);
      state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, Math.min(1, dt * 7.5));

      // Drift detection, tire smoke & skid marks
      state.slipAngle = totalSpeed > 2.5 ? Math.atan2(lateralSpeed, Math.abs(forwardSpeed)) : 0;
      const slipIntensity = THREE.MathUtils.clamp((Math.abs(state.slipAngle) - 0.12) / 0.42, 0, 1);
      state.isDrifting = (wantsDrift || slipIntensity > 0.25) && totalSpeed > 9 && !state.isOffRoad;

      if (state.isDrifting) {
        state.driftScore += Math.round(totalSpeed * (0.6 + slipIntensity) * dt * 18);
        const rearAxleZ = currentVehicleKey === 'truck' ? 2.1 : 1.32;
        const trackHalf = currentVehicleKey === 'truck' ? 1.05 : 0.88;
        [-trackHalf, trackHalf].forEach(sideOff => {
          const wx = state.x + newRightX * sideOff - newForwardX * rearAxleZ;
          const wz = state.z + newRightZ * sideOff - newForwardZ * rearAxleZ;
          spawnDriftSmoke(wx, state.y, wz);
          spawnSkidMark(wx, state.y, wz, state.yaw);
        });
      } else if (state.driftScore > 0) {
        state.driftScore = Math.max(0, Math.round(state.driftScore - dt * 120));
      }

      // Update Smoke Particles
      for (let i = 0; i < smokeParticles.length; i++) {
        const p = smokeParticles[i];
        if (!p.mesh.visible) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
          continue;
        }
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        const prog = 1 - p.life / p.maxLife;
        p.mesh.scale.setScalar(0.65 + prog * 1.9);
        p.mat.opacity = 0.44 * (1 - prog);
      }

      // Check Chai Dhaba Pitstops & Speed Cameras
      const speedKmhNow = Math.round(totalSpeed * 3.6);
      const activeChaiZones = isCityMode() ? cityWorld.chaiZones : chaiZones;
      for (let i = 0; i < activeChaiZones.length; i++) {
        const cz = activeChaiZones[i];
        const available = !cz.collected || (cz.cityZone && performance.now() - cz.collectedAt > 120000);
        if (available && Math.hypot(state.x - cz.x, state.z - cz.z) < 6.2) {
          cz.collected = true;
          cz.collectedAt = performance.now();
          state.nitroCharge = 1.0;
          state.chaiCount += 1;
          document.getElementById('hud-chai').textContent = state.chaiCount;
          savePlayerProgress();
          showEventToast('Chai Dhaba Pitstop! NOS Refilled (+1 Chai)', 'bg-amber-400');
        }
      }

      if (settings.policePursuitEnabled && !settings.freeDrive) {
        for (let i = 0; i < speedCameras.length; i++) {
          const sc = speedCameras[i];
          if (!sc.triggered && Math.abs(state.z - sc.z) < 4.5 && speedKmhNow > 140) {
            sc.triggered = true;
            state.pursuitTimer = 18.0;
            showEventToast(`Speed Camera Flash (${speedKmhNow} km/h)! Police Pursuit!`, 'bg-rose-500');
          }
        }
      }

      // Apply Car Transform & Wheel Spin
      carGroup.position.set(state.x, state.y + state.suspOffsetY, state.z);
      carGroup.rotation.order = 'YXZ';
      carGroup.rotation.y = state.yaw;
      carGroup.rotation.x = state.pitch;
      carGroup.rotation.z = state.roll;

      const wheelSpin = (forwardSpeed * dt) / 0.42;
      const frontWheels = vehicleRig ? vehicleRig.frontWheelCount : (currentVehicleKey === 'motorcycle' ? 1 : 2);
      wheels.forEach((w, idx) => {
        const spin = vehicleRig ? (forwardSpeed * dt) / w.userData.radius : wheelSpin;
        if (w.children[0]) w.children[0].rotation.x -= spin;
        if (w.children[1]) w.children[1].rotation.x -= spin;
        if (idx < frontWheels) {
          w.rotation.y = state.steerAngle - state.slipAngle * 0.45;
        }
      });

      const isBraking = (keys.brake && !wantsDrift) || (keys.backward && forwardSpeed > 0.5);
      tailLightMat.color.setHex(isBraking ? 0xff1e42 : (state.vehicleDamage > 0.55 ? 0x631b25 : 0x881337));
      const isReversing = forwardSpeed < -0.5;
      reverseLightMaterials.forEach(material => material.color.setHex(isReversing ? 0xffffff : 0x313944));

      const indicatorMode = settings.indicatorMode;
      const blinkOn = Math.floor(performance.now() / 430) % 2 === 0;
      if (vehicleRig) {
        const blinkL = blinkOn && (indicatorMode === 'hazards' || indicatorMode === 'left');
        const blinkR = blinkOn && (indicatorMode === 'hazards' || indicatorMode === 'right');
        vehicleRig.setLights({ head: headSpotL.intensity > 0, brake: isBraking, reverse: isReversing, left: blinkL, right: blinkR, exposure: renderer.toneMappingExposure });
      }
      turnSignalLights.forEach(light => {
        const selected = indicatorMode === 'hazards' ||
          (indicatorMode === 'left' && light.side < 0) ||
          (indicatorMode === 'right' && light.side > 0);
        light.material.color.setHex(selected && blinkOn ? 0xffa500 : 0x49310a);
      });

      // Supercar Afterburner & Gear-Shift Exhaust Flames
      if (exhaustFlames.length > 0) {
        const speedRatio = Math.max(0, forwardSpeed / veh.maxSpeed);
        const showFlame = settings.exhaustFlames && (
          state.isNitroActive ||
          backfireTimer > 0 ||
          (speedRatio > 0.52 && effectiveThrottle > 0.15)
        );
        const baseIntensity = state.isNitroActive
          ? 1.45
          : (backfireTimer > 0 ? 1.15 : Math.max(0, (speedRatio - 0.52) / 0.48) * effectiveThrottle);

        exhaustFlames.forEach(ef => {
          ef.group.visible = showFlame && baseIntensity > 0.05;
          if (ef.group.visible) {
            const flicker = 0.85 + Math.random() * 0.42;
            const lenScale = Math.max(0.35, baseIntensity) * flicker;
            ef.group.scale.set(0.9 + Math.random() * 0.25, 0.9 + Math.random() * 0.25, lenScale);
            if (state.isNitroActive || backfireTimer > 0) {
              ef.outerMat.color.setHex(0x06b6d4);
            } else {
              ef.outerMat.color.setHex(ef.isElectric ? 0x22d3ee : 0xf97316);
            }
          }
        });
      }

      // Update HUD Elements (Smoothly throttled DOM writes for zero frame stutter)
      const speedKmh = Math.round(totalSpeed * 3.6);
      const gear = forwardSpeed < -0.5 ? 'R' : (currentVehicleKey === 'ev_supercar' ? 'D' : 'D' + state.currentGear);

      if (speedKmh !== lastHudCache.speed || currentVehicleKey !== lastHudCache.vehicle) {
        lastHudCache.speed = speedKmh;
        lastHudCache.vehicle = currentVehicleKey;
        document.getElementById('hud-speed').textContent = speedKmh;
        const maxSpeedKmh = VEHICLES[currentVehicleKey].maxSpeed * 3.6;
        const speedFrac = Math.min(1, Math.max(0, speedKmh / maxSpeedKmh));
        const speedArcEl = document.getElementById('hud-speed-arc');
        if (speedArcEl) speedArcEl.style.strokeDashoffset = (284.84 * (1 - speedFrac)).toFixed(2);
        const needleEl = document.getElementById('hud-speed-needle');
        if (needleEl) needleEl.setAttribute('transform', `rotate(${(-120 + speedFrac * 240).toFixed(1)} 82 82)`);
      }
      if (gear !== lastHudCache.gear) {
        lastHudCache.gear = gear;
        document.getElementById('hud-gear').textContent = gear;
      }
      const distStr = (state.distanceMeters / 1000).toFixed(1) + ' km';
      if (distStr !== lastHudCache.dist) {
        lastHudCache.dist = distStr;
        document.getElementById('hud-dist').textContent = distStr;
      }

      const rpmLoad = Math.round(THREE.MathUtils.clamp(state.engineRpmNorm, 0, 1) * 100);
      if (rpmLoad !== lastHudCache.rpmLoad) {
        lastHudCache.rpmLoad = rpmLoad;
        const rpmBar = document.getElementById('hud-rpm-bar');
        setTextIfChanged(document.getElementById('hud-rpm-val'), `${rpmLoad}%`);
        if (rpmBar) rpmBar.style.width = `${rpmLoad}%`;
      }

      const condition = Math.round((1 - state.vehicleDamage) * 100);
      if (condition !== lastHudCache.condition) {
        lastHudCache.condition = condition;
        setTextIfChanged(document.getElementById('hud-condition'), `${condition}%`);
        const conditionBar = document.getElementById('hud-condition-bar');
        if (conditionBar) conditionBar.style.width = `${condition}%`;
        const conditionRow = document.querySelector('.hud-cond-row');
        if (conditionRow) conditionRow.dataset.condition = condition <= 30 ? 'critical' : condition <= 60 ? 'worn' : 'healthy';
      }

      const routeSupportsTraffic = Boolean(BIOMES[currentBiomeKey].lahoreType);
      const trafficEnabled = settings.trafficEnabled && routeSupportsTraffic;
      const trafficIndicator = document.getElementById('hud-traffic-ind');
      setTextIfChanged(document.getElementById('hud-traffic-val'), trafficEnabled ? 'ON' : 'OFF');
      if (trafficIndicator) trafficIndicator.dataset.active = String(trafficEnabled);

      const pedestrianCount = pedestrianSystem ? pedestrianSystem.getActiveCount() : 0;
      const pedestrianIndicator = document.getElementById('hud-ped-ind');
      setTextIfChanged(document.getElementById('hud-ped-val'), pedestrianCount ? String(pedestrianCount) : 'NONE');
      if (pedestrianIndicator) pedestrianIndicator.dataset.active = String(pedestrianCount > 0);

      const nitroPct = Math.round(state.nitroCharge * 100);
      if (nitroPct !== lastHudCache.nitro) {
        lastHudCache.nitro = nitroPct;
        const nitroBarEl = document.getElementById('hud-nitro-bar');
        if (nitroBarEl) nitroBarEl.style.width = nitroPct + '%';
        const nitroArcEl = document.getElementById('hud-nitro-arc');
        if (nitroArcEl) nitroArcEl.style.strokeDashoffset = (84.82 * (1 - nitroPct / 100)).toFixed(2);
      }

      const driftBox = document.getElementById('hud-drift-box');
      const driftDiv = document.getElementById('hud-drift-divider');
      const showDrift = state.driftScore > 5;
      setHiddenIfChanged(driftBox, !showDrift);
      setHiddenIfChanged(driftDiv, !showDrift);
      if (showDrift) setTextIfChanged(document.getElementById('hud-drift-score'), state.driftScore);

      // Time-Trial Sprint HUD update
      const ttHud = document.getElementById('timetrial-hud');
      if (settings.timeTrialEnabled && ttHud) {
        setHiddenIfChanged(ttHud, false);
        const covered = state.distanceMeters - state.ttStartDist;
        const remaining = Math.max(0, 1500 - covered);
        const elapsed = (performance.now() - state.ttStartTime) / 1000;
        setTextIfChanged(document.getElementById('tt-timer'), elapsed.toFixed(1) + 's');
        setTextIfChanged(document.getElementById('tt-remaining'), Math.round(remaining) + 'm left');
        if (remaining <= 0) {
          if (state.ttBestTime === null || elapsed < state.ttBestTime) {
            state.ttBestTime = elapsed;
            savePlayerProgress();
          }
          const bestEl = document.getElementById('tt-best');
          bestEl.classList.remove('hidden');
          bestEl.textContent = `Best: ${state.ttBestTime.toFixed(1)}s`;
          showEventToast(`1.5km Sprint Finished in ${elapsed.toFixed(1)}s!`, 'bg-sky-400');
          state.ttStartTime = performance.now();
          state.ttStartDist = state.distanceMeters;
        }
      } else if (ttHud) {
        setHiddenIfChanged(ttHud, true);
      }

      audio.update(
        speedKmh,
        effectiveThrottle,
        state.isOffRoad,
        slipIntensity,
        currentVehicleKey,
        state.engineRpmNorm,
        currentWeatherKey === 'rain',
        state.pursuitTimer > 0,
        state.scrapeTimer > 0 ? 0.65 : 0,
        isCityMode(),
        currentWeatherKey === 'night',
        state.shiftDelay
      );
    }

    // =========================================================================
    // 10. CAMERA MODES (CHASE, WORKING COCKPIT INTERIOR, SCENIC ORBIT)
    // =========================================================================
    const CAMERA_MODES = ['Chase Cam', 'Cockpit Cam', 'Orbit Cam'];
    let cameraModeIndex = 0;
    let orbitYawOffset = 0.55;
    let orbitPitchOffset = 0.24;
    let isDraggingOrbit = false;
    let lastPointerX = 0;
    let lastPointerY = 0;

    const currentCamPos = new THREE.Vector3(0, 4, 8);
    const currentCamLook = new THREE.Vector3(0, 1, -10);

    // Frame-rate independent exponential smoothing helper
    // Chase camera feel: lags under acceleration, closes in under braking, looks into corners,
    // banks a little, shakes gently at speed, and pulls in or rises instead of sitting in a tree
    const calmMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const camFeel = { boom: 1, rise: 0, roll: 0, lookSide: 0, surge: 0, prevSpeed: 0, shakeT: 0 };
    const camProbe = new THREE.Vector3();
    const speedVeil = document.getElementById('speed-veil');
    function cameraBlockedAt(x, y, z) {
      const net = cityWorld && cityWorld.network;
      if (!net || !net.colliders) return false;
      const list = net.colliders.query(x, z);
      for (let k = 0; k < list.length; k++) {
        const c = list[k];
        if (c.type === 'circle') {
          if (c.tag === 'tree') {
            // the collider is the trunk; the crown is ~3 m wide from 2 m up to ~8 m
            if (y > 1.6 && y < 8.5 && Math.hypot(x - c.x, z - c.z) < 3.0) return true;
          } else if (c.r >= 0.3 && y >= c.y0 - 0.2 && y <= c.y1 + 0.3 && Math.hypot(x - c.x, z - c.z) < c.r + 0.35) return true;   // thin poles just flick past
        } else if (c.type === 'box') {
          if (y < c.y0 - 0.2 || y > c.y1 + 0.3) continue;
          const lx = (x - c.cx) * c.c - (z - c.cz) * c.s;
          const lz = (x - c.cx) * c.s + (z - c.cz) * c.c;
          if (Math.abs(lx) < c.hx + 0.35 && Math.abs(lz) < c.hz + 0.35) return true;
        }
      }
      return false;
    }
    // Fraction of the boom (car -> camera) that is clear, sampled outwards from the car
    function clearBoom(ax, ay, az, bx, by, bz) {
      const steps = [0.3, 0.45, 0.6, 0.72, 0.84, 0.94, 1];
      let ok = 1;
      for (let i = 0; i < steps.length; i++) {
        const t = steps[i];
        camProbe.set(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
        if (cameraBlockedAt(camProbe.x, camProbe.y, camProbe.z)) return i === 0 ? 0.3 : steps[i - 1];
      }
      return ok;
    }

    function dampFactor(lambda, dt) {
      return 1 - Math.exp(-lambda * dt);
    }

    function updateCamera(dt) {
      const veh = VEHICLES[currentVehicleKey] || VEHICLES.coupe;

      const nitroFovBonus = state.isNitroActive ? 7.5 : 0;
      const targetFov = 58 + Math.min(Math.abs(state.speed) * 0.27, 16) + nitroFovBonus;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, dampFactor(6.5, dt));
        camera.updateProjectionMatrix();
      }

      if (cameraModeIndex !== 0 && camFeel.veil && speedVeil) { camFeel.veil = 0; speedVeil.style.opacity = 0; }
      if (cameraModeIndex === 0) {
        cockpitGroup.visible = false;
        cabinMeshes.forEach(m => { m.visible = true; });
        const velYaw = Math.hypot(state.vx, state.vz) > 4
          ? Math.atan2(-state.vx, -state.vz)
          : state.yaw;
        const blendYaw = state.yaw + Math.atan2(Math.sin(velYaw - state.yaw), Math.cos(velYaw - state.yaw)) * 0.35;
        const spd = Math.abs(state.speed);
        const topSpeed = Math.max(20, veh.maxSpeed || 40);
        // longitudinal g: the camera falls back as the car pulls away and closes in under braking
        const accel = dt > 0 ? (state.speed - camFeel.prevSpeed) / dt : 0;
        camFeel.prevSpeed = state.speed;
        camFeel.surge = THREE.MathUtils.lerp(camFeel.surge, THREE.MathUtils.clamp(accel / 10, -1, 1), dampFactor(3.2, dt));
        // look into the corner and bank with it
        const turn = state.yawRate * Math.min(1, spd / 18);
        camFeel.lookSide = THREE.MathUtils.lerp(camFeel.lookSide, THREE.MathUtils.clamp(turn * 5.5, -3.2, 3.2), dampFactor(3.5, dt));
        camFeel.roll = THREE.MathUtils.lerp(camFeel.roll, calmMotion ? 0 : THREE.MathUtils.clamp(state.yawRate * spd * 0.0022, -0.04, 0.04), dampFactor(4, dt));

        const dist = (veh.camDist + Math.min(spd * 0.034, 1.6) + camFeel.surge * 0.7) * camFeel.boom;
        const height = veh.camHeight + Math.min(spd * 0.01, 0.5) - camFeel.surge * 0.12 + camFeel.rise;
        const desiredPos = new THREE.Vector3(
          state.x + Math.sin(blendYaw) * dist,
          state.y + height - state.pitch * 2.2,
          state.z + Math.cos(blendYaw) * dist
        );
        const rightX = Math.cos(state.yaw), rightZ = -Math.sin(state.yaw);
        const desiredLook = new THREE.Vector3(
          state.x - Math.sin(state.yaw) * 14 - rightX * camFeel.lookSide,
          state.y + 1.3 + state.pitch * 6,
          state.z - Math.cos(state.yaw) * 14 - rightZ * camFeel.lookSide
        );
        if (state.camSnap) {
          // Teleport (spawn / reset): jump straight behind the car instead of sweeping across the map
          state.camSnap = false;
          camFeel.boom = 1; camFeel.rise = 0; camFeel.surge = 0; camFeel.lookSide = 0; camFeel.roll = 0;
          currentCamPos.copy(desiredPos);
          currentCamLook.copy(desiredLook);
        } else {
          currentCamPos.lerp(desiredPos, dampFactor(11.5, dt));
          currentCamLook.lerp(desiredLook, dampFactor(14.5, dt));
        }
        // keep trees and walls out of the lens: shorten the boom quickly, lift a little, relax slowly
        if (isCityMode()) {
          const clear = clearBoom(state.x, state.y + 1.4, state.z, currentCamPos.x, currentCamPos.y, currentCamPos.z);
          const want = clear < 1 ? Math.max(0.45, clear * camFeel.boom - 0.05) : 1;
          camFeel.boom = THREE.MathUtils.lerp(camFeel.boom, want, dampFactor(want < camFeel.boom ? 14 : 2.2, dt));
          camFeel.rise = THREE.MathUtils.lerp(camFeel.rise, clear < 1 ? 1.1 : 0, dampFactor(clear < 1 ? 8 : 1.5, dt));
        } else {
          camFeel.boom = 1; camFeel.rise = 0;
        }
        camera.position.copy(currentCamPos);
        // a soft road rumble that grows near top speed and with nitro
        if (!calmMotion) {
          camFeel.shakeT += dt;
          const k = Math.max(0, spd / topSpeed - 0.55) * 1.6 + (state.isNitroActive ? 0.35 : 0) + (state.isOffRoad && spd > 4 ? 0.3 : 0);
          if (k > 0) {
            const t = camFeel.shakeT;
            const a = Math.min(k, 1) * 0.035;
            camera.position.x += (Math.sin(t * 31.7) + Math.sin(t * 17.3 + 1.3) * 0.6) * a;
            camera.position.y += (Math.sin(t * 27.1 + 0.7) + Math.sin(t * 13.9) * 0.5) * a * 0.8;
          }
        }
        camera.lookAt(currentCamLook);
        if (camFeel.roll) camera.rotateZ(camFeel.roll);
        if (speedVeil) {
          const v = Math.round(Math.min(1, Math.max(0, spd / topSpeed - 0.35) * 1.7 + (state.isNitroActive ? 0.4 : 0)) * 50) / 50;
          if (v !== camFeel.veil) { camFeel.veil = v; speedVeil.style.opacity = v; }
          if (state.isNitroActive !== camFeel.veilNitro) { camFeel.veilNitro = state.isNitroActive; speedVeil.classList.toggle('is-nitro', state.isNitroActive); }
        }

      } else if (cameraModeIndex === 1) {
        cockpitGroup.visible = true;
        cabinMeshes.forEach(m => { m.visible = false; });
        steeringWheelGroup.rotation.z = state.steerAngle * 2.4;
        const rpmScale = Math.max(0.1, state.engineRpmNorm);
        rpmGaugeBar.scale.x = rpmScale;
        rpmGaugeMat.color.setHex(rpmScale > 0.85 ? 0xf43f5e : (rpmScale > 0.55 ? 0xfbbf24 : 0x34d399));

        if (currentWeatherKey === 'rain') {
          const wipeAngle = Math.sin(performance.now() * 0.008) * 0.65;
          wiperLeft.rotation.z = wipeAngle;
          wiperRight.rotation.z = wipeAngle;
        } else {
          wiperLeft.rotation.z = 0;
          wiperRight.rotation.z = 0;
        }

        const forwardX = -Math.sin(state.yaw);
        const forwardZ = -Math.cos(state.yaw);
        const rightX = Math.cos(state.yaw);
        const rightZ = -Math.sin(state.yaw);
        camera.position.set(
          state.x - rightX * 0.34 + forwardX * (veh.hoodZ + 0.35),
          state.y + veh.hoodY + 0.08 + state.suspOffsetY,
          state.z - rightZ * 0.34 + forwardZ * (veh.hoodZ + 0.35)
        );
        camera.lookAt(
          state.x - rightX * 0.25 + forwardX * 26,
          state.y + veh.hoodY + state.pitch * 18,
          state.z - rightZ * 0.25 + forwardZ * 26
        );
        currentCamPos.copy(camera.position);

      } else {
        cockpitGroup.visible = false;
        cabinMeshes.forEach(m => { m.visible = true; });
        const radius = veh.camDist + 2.6;
        const totalYaw = state.yaw + orbitYawOffset;
        const desiredPos = new THREE.Vector3(
          state.x + Math.sin(totalYaw) * Math.cos(orbitPitchOffset) * radius,
          state.y + 1.6 + Math.sin(orbitPitchOffset) * radius,
          state.z + Math.cos(totalYaw) * Math.cos(orbitPitchOffset) * radius
        );
        currentCamPos.lerp(desiredPos, Math.min(1, dt * 7));
        camera.position.copy(currentCamPos);
        camera.lookAt(state.x, state.y + 1.2, state.z);
      }

      // Start Driving from the landing tour: the camera descends from the sky to the chase view
      if (introSwoop) {
        introSwoop.t += dt / introSwoop.dur;
        const k = Math.min(1, introSwoop.t);
        const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
        // the drive camera's own look point, 20 m along its view direction
        camera.getWorldDirection(swoopLook).multiplyScalar(20).add(camera.position);
        swoopLook.lerp(introSwoop.fromLook, 1 - e);
        swoopPos.copy(introSwoop.from).lerp(camera.position, e);
        camera.position.copy(swoopPos);
        camera.lookAt(swoopLook);
        if (k >= 1) introSwoop = null;
      }

      if (renderFx) {
        renderFx.follow(state.x - Math.sin(state.yaw) * 18, state.y, state.z - Math.cos(state.yaw) * 18);
      } else {
        skyDome.position.copy(camera.position);
        sunLight.position.set(state.x + 45, state.y + 75, state.z - 50);
        sunLight.target.position.set(state.x, state.y, state.z - 20);
        sunLight.target.updateMatrixWorld();
      }
    }

    // =========================================================================
    // 11. 3D PERSPECTIVE SIDE RADAR & INTERACTIVE FULL 3D ROUTE MAP (M)
    // =========================================================================
    const minimapCanvas = document.getElementById('minimap-canvas');
    const minimapCtx = minimapCanvas.getContext('2d');

    function getUpcomingLandmarks(maxCount = 3) {
      const biome = BIOMES[currentBiomeKey];
      const currentDist = Math.max(0, -state.z);
      const list = [];
      if (!biome.landmarks || settings.freeDrive) return list;

      biome.landmarks.forEach(lm => {
        const k = Math.max(0, Math.ceil((currentDist - lm.offset) / lm.interval));
        const d = k * lm.interval + lm.offset;
        if (d >= currentDist - 15) {
          list.push({ name: lm.name, dist: d, ahead: d - currentDist, side: lm.side || 0 });
        }
      });
      list.sort((a, b) => a.ahead - b.ahead);
      return list.slice(0, maxCount);
    }

    function renderSideRadar() {
      const w = minimapCanvas.width;
      const h = minimapCanvas.height;
      minimapCtx.clearRect(0, 0, w, h);

      if (isCityMode() && cityNav) {
        cityNav.renderMinimap(minimapCtx, w, h, cityPlayer(), true);
        const nextLm = document.getElementById('minimap-next-landmark');
        const nextDist = document.getElementById('minimap-next-dist');
        if (cityNav.destination) {
          const destName = cityNav.destination.name;
          setTextIfChanged(nextLm, logbook && logbook.total && !logbook.isFound(destName) ? 'Hidden place' : destName);
          setTextIfChanged(nextDist, Math.round(cityNav.remaining() / 10) * 10 + 'm');
        } else {
          setTextIfChanged(nextLm, 'Press J to navigate');
          setTextIfChanged(nextDist, 'GPS');
        }
        return;
      }

      const cx = w * 0.5;
      const baseY = h - 20;
      const biome = BIOMES[currentBiomeKey];

      // Subtle 3D perspective grid lines
      minimapCtx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      minimapCtx.lineWidth = 1;
      for (let r = 1; r <= 4; r++) {
        const y = baseY - r * 26;
        minimapCtx.beginPath();
        minimapCtx.moveTo(12, y);
        minimapCtx.lineTo(w - 12, y);
        minimapCtx.stroke();
      }

      if (!settings.freeDrive) {
        // Draw Canal Ribbon if active
        if (biome.waterEnabled) {
          minimapCtx.beginPath();
          for (let step = 0; step <= 20; step++) {
            const ahead = step * 18;
            const z = state.z - ahead;
            const rc = getRoadCenterAtZ(z);
            const persp = 1 - (ahead / 380) * 0.52;
            const sx = cx + (rc.x - state.x + 15) * 0.72 * persp;
            const sy = baseY - (ahead / 360) * (h - 34);
            if (step === 0) minimapCtx.moveTo(sx, sy);
            else minimapCtx.lineTo(sx, sy);
          }
          minimapCtx.strokeStyle = 'rgba(20, 184, 166, 0.55)';
          minimapCtx.lineWidth = 5;
          minimapCtx.stroke();
        }

        // Draw 3D Perspective Road Path
        minimapCtx.beginPath();
        for (let step = 0; step <= 24; step++) {
          const ahead = step * 15;
          const z = state.z - ahead;
          const rc = getRoadCenterAtZ(z);
          const persp = 1 - (ahead / 380) * 0.52;
          const sx = cx + (rc.x - state.x) * 0.72 * persp;
          const sy = baseY - (ahead / 360) * (h - 34);
          if (step === 0) minimapCtx.moveTo(sx, sy);
          else minimapCtx.lineTo(sx, sy);
        }
        minimapCtx.strokeStyle = '#38bdf8';
        minimapCtx.lineWidth = 3.5;
        minimapCtx.stroke();
      }

      // Upcoming Landmarks
      const upcoming = getUpcomingLandmarks(3);
      upcoming.forEach(lm => {
        if (lm.ahead > 360) return;
        const z = -lm.dist;
        const rc = getRoadCenterAtZ(z);
        const persp = 1 - (lm.ahead / 380) * 0.52;
        const sx = cx + (rc.x - state.x + lm.side * 12) * 0.72 * persp;
        const sy = baseY - (lm.ahead / 360) * (h - 34);

        minimapCtx.fillStyle = '#fbbf24';
        minimapCtx.beginPath();
        minimapCtx.arc(sx, sy, 3.8 * persp + 1.5, 0, Math.PI * 2);
        minimapCtx.fill();
      });

      // Player Arrow
      minimapCtx.save();
      minimapCtx.translate(cx, baseY);
      minimapCtx.rotate(-state.yaw);
      minimapCtx.fillStyle = '#34d399';
      minimapCtx.beginPath();
      minimapCtx.moveTo(0, -7);
      minimapCtx.lineTo(5, 5);
      minimapCtx.lineTo(0, 2);
      minimapCtx.lineTo(-5, 5);
      minimapCtx.closePath();
      minimapCtx.fill();
      minimapCtx.restore();

      const nextLmEl = document.getElementById('minimap-next-landmark');
      const nextDistEl = document.getElementById('minimap-next-dist');
      if (settings.freeDrive) {
        setTextIfChanged(nextLmEl, 'Open Horizon');
        setTextIfChanged(nextDistEl, 'FREE');
      } else if (upcoming.length > 0) {
        setTextIfChanged(nextLmEl, upcoming[0].name);
        setTextIfChanged(nextDistEl, Math.max(0, Math.round(upcoming[0].ahead)) + 'm');
      } else {
        setTextIfChanged(nextLmEl, 'Scenic Road');
        setTextIfChanged(nextDistEl, '3D Map');
      }
    }

    // Full Interactive 3D Map Modal
    const map3dModal = document.getElementById('map3d-modal');
    const map3dCanvas = document.getElementById('map3d-canvas');
    let is3DMapOpen = false;
    let map3dRenderer = null;
    let map3dScene = null;
    let map3dCamera = null;
    let map3dOrbitYaw = 0.65;
    let map3dOrbitPitch = 0.55;
    let map3dDragging = false;
    let map3dLastX = 0;
    let map3dLastY = 0;
    let map3dDistance = 54;
    let map3dOffsetZ = 4;
    const map3dTarget = new THREE.Vector3(0, 0, -18);
    let map3dMode = 'street';      // real-street maps: 'street' top-down map (default) or '3d' city model
    let lahore3DMap = null;
    const mapViewToggle = document.getElementById('map-view-toggle');

    // Fast-travel buttons for every real place on the current map
    function populateMapPlaces() {
      const places = document.getElementById('map3d-places');
      places.innerHTML = '';
      if (!cityWorld) return;
      cityWorld.network.pois.forEach(poi => {
        const btn = document.createElement('button');
        const d = Math.hypot(poi.x - state.x, poi.z - state.z);
        btn.className = 'glass-btn rounded-full px-3 py-1.5 text-xs font-medium bg-white/10 text-sky-200 border border-sky-300/30 cursor-pointer';
        btn.textContent = `Navigate to ${poi.name} (${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'})`;
        btn.addEventListener('click', () => {
          if (cityNav) cityNav.setDestination(poi, null, cityPlayer());
          toggle3DMap(false);
        });
        places.appendChild(btn);
      });
    }

    function rebuild3DMapScene() {
      if (!map3dRenderer) {
        map3dRenderer = new THREE.WebGLRenderer({ canvas: map3dCanvas, antialias: true });
        map3dScene = new THREE.Scene();
        map3dScene.background = new THREE.Color(0x090d16);
        map3dCamera = new THREE.PerspectiveCamera(48, 2, 0.5, 400);
      }

      while (map3dScene.children.length > 0) {
        map3dScene.remove(map3dScene.children[0]);
      }

      const amb = new THREE.AmbientLight(0xffffff, 0.8);
      const dir = new THREE.DirectionalLight(0xfef3c7, 1.1);
      dir.position.set(25, 45, 20);
      map3dScene.add(amb, dir);

      const grid = new THREE.GridHelper(140, 28, 0x1e293b, 0x0f172a);
      if (lahore3DMap) { lahore3DMap.dispose(); lahore3DMap = null; }
      const realMap = Boolean(isCityMode() && realWorld && cityWorld && cityWorld.map);
      const useStreetMap = realMap && map3dMode === 'street';
      if (!realMap) map3dScene.add(grid);

      map3dCanvas.classList.toggle('hidden', useStreetMap);
      map2dCanvas.classList.toggle('hidden', !useStreetMap);
      map2dControls.classList.toggle('hidden', !useStreetMap);
      map2dGoogle.classList.toggle('hidden', !useStreetMap);
      if (mapViewToggle) {
        mapViewToggle.classList.toggle('hidden', !realMap);
        mapViewToggle.textContent = useStreetMap ? '3D city' : 'Street map';
      }
      document.getElementById('map3d-hint').textContent = useStreetMap
        ? 'Real street map · drag to move · scroll or +/− to zoom'
        : realMap
          ? 'Real 3D Lahore · drag to rotate · scroll to zoom'
          : '3D Elevation & Landmark View • Drag to rotate';
      if (useStreetMap) {
        map2dView.cx = state.x;
        map2dView.cz = state.z;
        map2dView.follow = true;
        map2dCenterBtn.classList.add('is-following');
        map2dGoogle.href = realWorld.googleMapsUrl(state.x, state.z);
      }

      if (realMap) {
        map3dTarget.set(0, 0, 0);
        map3dDistance = 62;
        map3dOffsetZ = 0;
        map2dView.cx = state.x;
        map2dView.cz = state.z;
        map2dGoogle.href = realWorld.googleMapsUrl(state.x, state.z);
        document.getElementById('map3d-title').querySelector('span:last-child').textContent =
          `3D Lahore map: ${realWorld.mapName}`;
        if (MellowCity.createLahoreMap) {
          lahore3DMap = MellowCity.createLahoreMap(THREE, cityWorld, {
            player: state,
            route: cityNav ? cityNav.route : null,
            destination: cityNav ? cityNav.destination : null
          });
          map3dScene.add(lahore3DMap.group);
        } else if (cityNav) {
          cityNav.buildOverview(map3dScene, state);
        }
        populateMapPlaces();
        return;
      }

      map3dTarget.set(0, 0, -18);
      map3dDistance = 54;
      map3dOffsetZ = 4;

      if (isCityMode() && cityNav) {
        cityNav.buildOverview(map3dScene, state);
        document.getElementById('map3d-title').querySelector('span:last-child').textContent =
          'City Navigator: Lahore Road Network';
        populateMapPlaces();
        return;
      }

      const biome = BIOMES[currentBiomeKey];
      const baseZ = state.z;
      const pts = [];
      for (let i = -40; i <= 260; i += 8) {
        const wz = baseZ - i;
        const rc = getRoadCenterAtZ(wz);
        pts.push(new THREE.Vector3((rc.x - state.x) * 0.25, rc.y * 0.35 + 0.3, -i * 0.25));
      }
      const roadCurve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(roadCurve, 64, 0.65, 6, false);
      const tubeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0369a1, emissiveIntensity: 0.4 });
      map3dScene.add(new THREE.Mesh(tubeGeo, tubeMat));

      // Player Beacon
      const carPin = new THREE.Mesh(
        new THREE.ConeGeometry(1.1, 2.6, 8),
        new THREE.MeshBasicMaterial({ color: 0x34d399 })
      );
      carPin.position.set(0, 1.6, 0);
      map3dScene.add(carPin);

      // Populate Fast-Travel Place Buttons & 3D Landmark Pins
      const placesContainer = document.getElementById('map3d-places');
      placesContainer.innerHTML = '';
      document.getElementById('map3d-title').querySelector('span:last-child').textContent =
        '3D Route Navigator — ' + biome.name;

      const currentDist = Math.max(0, -state.z);
      if (biome.landmarks) {
        biome.landmarks.forEach((lm, idx) => {
          const targetDist = Math.max(lm.offset, Math.ceil((currentDist + 60) / lm.interval) * lm.interval + lm.offset);
          const wz = -targetDist;
          const rc = getRoadCenterAtZ(wz);
          const px = (rc.x - state.x + (lm.side || 0) * 14) * 0.25;
          const pz = (wz - state.z) * 0.25;

          const pin = new THREE.Mesh(
            new THREE.BoxGeometry(1.8, 4.2, 1.8),
            new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.35 })
          );
          pin.position.set(px, 2.2, pz);
          map3dScene.add(pin);

          const btn = document.createElement('button');
          btn.className = 'glass-btn rounded-full px-3 py-1.5 text-xs font-medium bg-white/10 text-amber-200 border border-amber-300/30 cursor-pointer';
          btn.textContent = `Jump to ${lm.name} (${Math.round(targetDist - currentDist)}m)`;
          btn.addEventListener('click', () => {
            const destZ = -(targetDist - 28);
            const destRc = getRoadCenterAtZ(destZ);
            const destTang = getRoadTangentAtZ(destZ);
            state.x = destRc.x;
            state.y = destRc.y;
            state.z = destZ;
            state.yaw = destTang.yaw;
            state.vx = 0;
            state.vz = 0;
            state.speed = 0;
            updateChunks(state.z);
            toggle3DMap(false);
          });
          placesContainer.appendChild(btn);
        });
      }
    }

    // Real-street routes show a top-down street map (js/real-world-view.js) instead of the 3D overview
    const map2dCanvas = document.getElementById('map2d-canvas');
    const map2dControls = document.getElementById('map2d-controls');
    const map2dGoogle = document.getElementById('map2d-google');
    // follow: keep the car in the middle until the player drags the map (◎ turns it back on)
    const map2dView = { cx: 0, cz: 0, scale: 0.55, route: null, destination: null, follow: true };
    let map2dLinkFrame = 0;
    let map2dDrag = null;
    function zoomMap2d(f) {
      map2dView.scale = THREE.MathUtils.clamp(map2dView.scale * f, 0.15, 3);
    }
    map2dCanvas.addEventListener('pointerdown', e => {
      map2dDrag = { x: e.clientX, y: e.clientY };
      map2dView.follow = false;
      map2dCenterBtn.classList.remove('is-following');
      map2dCanvas.setPointerCapture(e.pointerId);
    });
    map2dCanvas.addEventListener('pointermove', e => {
      if (!map2dDrag) return;
      const k = 1 / map2dView.scale;
      map2dView.cx -= (e.clientX - map2dDrag.x) * k;
      map2dView.cz -= (e.clientY - map2dDrag.y) * k;
      map2dDrag = { x: e.clientX, y: e.clientY };
      if (realWorld) map2dGoogle.href = realWorld.googleMapsUrl(map2dView.cx, map2dView.cz);
    });
    map2dCanvas.addEventListener('pointerup', () => { map2dDrag = null; });
    map2dCanvas.addEventListener('wheel', e => {
      e.preventDefault();
      zoomMap2d(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });
    document.getElementById('map2d-zoom-in').addEventListener('click', () => zoomMap2d(1.3));
    document.getElementById('map2d-zoom-out').addEventListener('click', () => zoomMap2d(1 / 1.3));
    const map2dCenterBtn = document.getElementById('map2d-center');
    map2dCenterBtn.addEventListener('click', () => {
      map2dView.follow = true;
      map2dCenterBtn.classList.add('is-following');
      map2dView.cx = state.x;
      map2dView.cz = state.z;
      if (realWorld) map2dGoogle.href = realWorld.googleMapsUrl(state.x, state.z);
    });
    function renderStreetMapFrame() {
      const rect = map2dCanvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
      if (!w || !h) return;
      if (map2dCanvas.width !== w || map2dCanvas.height !== h) { map2dCanvas.width = w; map2dCanvas.height = h; }
      const route = cityNav && cityNav.route;
      map2dView.route = route ? route.path.pts : null;
      map2dView.destination = cityNav ? cityNav.destination : null;
      map2dView.dpr = dpr;
      if (map2dView.follow) {
        map2dView.cx = state.x;
        map2dView.cz = state.z;
        if (++map2dLinkFrame % 60 === 0) map2dGoogle.href = realWorld.googleMapsUrl(state.x, state.z);
      }
      realWorld.drawMap(map2dCanvas, state, map2dView);
    }

    function render3DMapFrame() {
      if (is3DMapOpen && realWorld && isCityMode() && map3dMode === 'street') { renderStreetMapFrame(); return; }
      if (!is3DMapOpen || !map3dRenderer) return;
      const rect = map3dCanvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        map3dRenderer.setSize(rect.width, rect.height, false);
        map3dCamera.aspect = rect.width / rect.height;
        map3dCamera.updateProjectionMatrix();
      }
      if (lahore3DMap) lahore3DMap.update();
      const dist = map3dDistance;
      map3dCamera.position.set(
        Math.sin(map3dOrbitYaw) * Math.cos(map3dOrbitPitch) * dist,
        Math.sin(map3dOrbitPitch) * dist,
        Math.cos(map3dOrbitYaw) * Math.cos(map3dOrbitPitch) * dist + map3dTarget.z + map3dOffsetZ
      );
      map3dCamera.lookAt(map3dTarget);
      map3dRenderer.render(map3dScene, map3dCamera);
    }

    // 3D map camera controls: drag rotates, wheel zooms (the hint promised this but the old
    // view never wired pointerdown, so orbiting did nothing).
    map3dCanvas.addEventListener('pointerdown', e => {
      if (map3dCanvas.classList.contains('hidden')) return;
      map3dDragging = true;
      map3dLastX = e.clientX;
      map3dLastY = e.clientY;
      map3dCanvas.setPointerCapture?.(e.pointerId);
    });
    map3dCanvas.addEventListener('wheel', e => {
      if (map3dCanvas.classList.contains('hidden')) return;
      e.preventDefault();
      map3dDistance = THREE.MathUtils.clamp(map3dDistance * (e.deltaY > 0 ? 1.14 : 1 / 1.14), 22, 170);
    }, { passive: false });
    if (mapViewToggle) {
      mapViewToggle.addEventListener('click', () => {
        map3dMode = map3dMode === '3d' ? 'street' : '3d';
        rebuild3DMapScene();
      });
    }

    function toggle3DMap(forceState) {
      is3DMapOpen = typeof forceState === 'boolean' ? forceState : !is3DMapOpen;
      map3dModal.classList.toggle('hidden', !is3DMapOpen);
      if (is3DMapOpen) {
        rebuild3DMapScene();
        // Tiled maps: fetch every tile's outlines for the map (about 400 KB, no 3D building);
        // the street map redraws each frame, the 3D city is rebuilt once they have arrived
        if (isCityMode() && cityWorld && cityWorld.loadAllTileData) {
          cityWorld.loadAllTileData().then(() => {
            if (is3DMapOpen && map3dMode === '3d') rebuild3DMapScene();
          });
        }
      }
    }

    // =========================================================================
    // 11B. INTERACTIVE 3D WORLD GLOBE — SWITCH COUNTRIES & CITIES (W)
    // =========================================================================
    const worldMapModal = document.getElementById('worldmap-modal');
    const globeCanvas = document.getElementById('globe-canvas');
    let isWorldMapOpen = false;
    let globeRenderer = null;
    let globeScene = null;
    let globeCamera = null;
    let globeMeshGroup = null;
    let globeYaw = -1.25;
    let globePitch = 0.35;
    let globeTargetYaw = -1.25;
    let globeTargetPitch = 0.35;
    let globeDragging = false;
    let globeLastX = 0;
    let globeLastY = 0;

    function latLonToVec3(lat, lon, radius) {
      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lon + 180) * (Math.PI / 180);
      return new THREE.Vector3(
        -radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    }

    function init3DWorldGlobe() {
      if (globeRenderer) return;
      globeRenderer = new THREE.WebGLRenderer({ canvas: globeCanvas, antialias: true, alpha: true });
      globeScene = new THREE.Scene();
      globeCamera = new THREE.PerspectiveCamera(42, 1.3, 0.1, 100);
      globeCamera.position.set(0, 0, 6.2);

      const amb = new THREE.AmbientLight(0xffffff, 0.75);
      const dir = new THREE.DirectionalLight(0xfef3c7, 1.25);
      dir.position.set(6, 5, 8);
      globeScene.add(amb, dir);

      globeMeshGroup = new THREE.Group();
      globeScene.add(globeMeshGroup);

      // Stylized Procedural Continents + Ocean Sphere Texture
      const texCanvas = document.createElement('canvas');
      texCanvas.width = 512;
      texCanvas.height = 256;
      const tctx = texCanvas.getContext('2d');
      tctx.fillStyle = '#0c4a6e';
      tctx.fillRect(0, 0, 512, 256);

      // Latitude / Longitude Grid Lines
      tctx.strokeStyle = 'rgba(56, 189, 248, 0.18)';
      tctx.lineWidth = 1;
      for (let x = 0; x <= 512; x += 32) {
        tctx.beginPath(); tctx.moveTo(x, 0); tctx.lineTo(x, 256); tctx.stroke();
      }
      for (let y = 0; y <= 256; y += 32) {
        tctx.beginPath(); tctx.moveTo(0, y); tctx.lineTo(512, y); tctx.stroke();
      }

      // Stylized Continental Landmasses
      tctx.fillStyle = '#065f46';
      const blobs = [
        [95, 75, 48, 32], [130, 155, 28, 42], // Americas
        [255, 68, 38, 22], [268, 128, 32, 40], // Europe & Africa
        [355, 78, 65, 34], [415, 175, 26, 20]  // Asia (Pakistan/Japan) & Australia
      ];
      blobs.forEach(([bx, by, rx, ry]) => {
        tctx.beginPath();
        tctx.ellipse(bx, by, rx, ry, 0.15, 0, Math.PI * 2);
        tctx.fill();
      });

      const earthTex = new THREE.CanvasTexture(texCanvas);
      const earthSphere = new THREE.Mesh(
        new THREE.SphereGeometry(2.0, 36, 24),
        new THREE.MeshStandardMaterial({ map: earthTex, roughness: 0.55, metalness: 0.15 })
      );
      const atmoSphere = new THREE.Mesh(
        new THREE.SphereGeometry(2.08, 32, 20),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14, side: THREE.BackSide })
      );
      globeMeshGroup.add(earthSphere, atmoSphere);

      // Add Glowing Pins for Every Country & City Route
      Object.entries(BIOMES).forEach(([bKey, bData]) => {
        if (typeof bData.lat !== 'number') return;
        const pos = latLonToVec3(bData.lat, bData.lon, 2.04);
        const pin = new THREE.Mesh(
          new THREE.SphereGeometry(0.075, 10, 10),
          new THREE.MeshBasicMaterial({ color: bData.country === 'Pakistan' ? 0x34d399 : 0xfbbf24 })
        );
        pin.position.copy(pos);
        globeMeshGroup.add(pin);
      });
    }

    function populateWorldCitiesDirectory() {
      const container = document.getElementById('world-cities-list');
      container.innerHTML = '';

      const grouped = {};
      Object.entries(BIOMES).forEach(([key, b]) => {
        const cName = b.country || 'World';
        if (!grouped[cName]) grouped[cName] = [];
        grouped[cName].push({ key, ...b });
      });

      Object.entries(grouped).forEach(([country, routes]) => {
        const card = document.createElement('div');
        card.className = 'p-3 rounded-2xl bg-white/5 border border-white/10 flex flex-col gap-2';

        const header = document.createElement('div');
        header.className = 'flex items-center justify-between';
        header.innerHTML = `<span class="text-xs font-bold tracking-wide text-sky-300 uppercase">${country}</span>
          <span class="text-[10px] text-white/50">${routes.length} Route${routes.length > 1 ? 's' : ''}</span>`;
        card.appendChild(header);

        const btnWrap = document.createElement('div');
        btnWrap.className = 'flex flex-wrap gap-1.5';
        routes.forEach(r => {
          const isCurrent = r.key === currentBiomeKey;
          const btn = document.createElement('button');
          btn.className = `glass-btn rounded-full px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
            isCurrent
              ? 'bg-emerald-400 text-slate-950 font-semibold'
              : 'bg-white/10 text-white/90 hover:bg-white/20'
          }`;
          btn.textContent = `${r.city} — ${r.name.replace(/^[^:]+:\s*/, '')}`;
          btn.addEventListener('mouseenter', () => {
            if (typeof r.lat === 'number') {
              globeTargetYaw = -(r.lon + 90) * (Math.PI / 180);
              globeTargetPitch = THREE.MathUtils.clamp(r.lat * (Math.PI / 180) * 0.7, -0.8, 0.8);
            }
          });
          btn.addEventListener('click', () => {
            applyBiome(r.key);
            toggleWorldMap(false);
            showEventToast(`Arrived in ${r.city}, ${r.country}!`, 'bg-sky-400');
          });
          btnWrap.appendChild(btn);
        });
        card.appendChild(btnWrap);
        container.appendChild(card);
      });
    }

    function toggleWorldMap(forceState) {
      isWorldMapOpen = typeof forceState === 'boolean' ? forceState : !isWorldMapOpen;
      worldMapModal.classList.toggle('hidden', !isWorldMapOpen);
      if (isWorldMapOpen) {
        init3DWorldGlobe();
        populateWorldCitiesDirectory();
        const cur = BIOMES[currentBiomeKey];
        if (cur && typeof cur.lon === 'number') {
          globeTargetYaw = -(cur.lon + 90) * (Math.PI / 180);
          globeTargetPitch = THREE.MathUtils.clamp(cur.lat * (Math.PI / 180) * 0.7, -0.8, 0.8);
        }
      }
    }

    function renderWorldGlobeFrame(dt) {
      if (!isWorldMapOpen || !globeRenderer || !globeMeshGroup) return;
      const rect = globeCanvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        globeRenderer.setSize(rect.width, rect.height, false);
        globeCamera.aspect = rect.width / rect.height;
        globeCamera.updateProjectionMatrix();
      }
      if (!globeDragging) {
        globeTargetYaw += dt * 0.14;
      }
      globeYaw = THREE.MathUtils.lerp(globeYaw, globeTargetYaw, dampFactor(7, dt));
      globePitch = THREE.MathUtils.lerp(globePitch, globeTargetPitch, dampFactor(7, dt));
      globeMeshGroup.rotation.y = globeYaw;
      globeMeshGroup.rotation.x = globePitch;
      globeRenderer.render(globeScene, globeCamera);
    }

    globeCanvas.addEventListener('pointerdown', e => {
      globeDragging = true;
      globeLastX = e.clientX;
      globeLastY = e.clientY;
    });
    window.addEventListener('pointermove', e => {
      if (globeDragging) {
        globeTargetYaw += (e.clientX - globeLastX) * 0.008;
        globeTargetPitch = THREE.MathUtils.clamp(globeTargetPitch + (e.clientY - globeLastY) * 0.006, -1.1, 1.1);
        globeLastX = e.clientX;
        globeLastY = e.clientY;
      }
    });
    window.addEventListener('pointerup', () => {
      globeDragging = false;
    });
    window.addEventListener('pointermove', e => {
      if (map3dDragging) {
        map3dOrbitYaw -= (e.clientX - map3dLastX) * 0.008;
        map3dOrbitPitch = THREE.MathUtils.clamp(map3dOrbitPitch + (e.clientY - map3dLastY) * 0.006, 0.2, 1.35);
        map3dLastX = e.clientX;
        map3dLastY = e.clientY;
      }
      if (isDraggingOrbit && cameraModeIndex === 2) {
        orbitYawOffset -= (e.clientX - lastPointerX) * 0.006;
        orbitPitchOffset = THREE.MathUtils.clamp(orbitPitchOffset + (e.clientY - lastPointerY) * 0.005, 0.06, 1.15);
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
      }
    });
    window.addEventListener('pointerup', () => {
      map3dDragging = false;
      isDraggingOrbit = false;
    });

    canvas.addEventListener('pointerdown', e => {
      if (cameraModeIndex === 2) {
        isDraggingOrbit = true;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
      }
    });

    // =========================================================================
    // 12. AMBIENT TRAFFIC UPDATES, BIOME/WEATHER SWITCHING & INPUT HANDLERS
    // =========================================================================
    const keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      brake: false,
      drift: false,
      nitro: false
    };

    let cityLodTimer = 0;
    let menuTileTimer = 0;
    function updateCityTraffic(dt) {
      trafficSignalGroup.visible = false;
      activeTrafficSignalZ = null;
      orangeTrainGroup.visible = false;
      const player = cityPlayer();
      const focus = attract && attract.active ? attract.focus() : null;
      const trafficAnchor = focus ? Object.assign({}, player, { x: focus.x, z: focus.z, speed: 0 }) : player;
      cityLodTimer -= dt;
      if (cityLodTimer <= 0 && cityWorld.updateLod && !focus) {
        cityLodTimer = 0.25;
        cityWorld.updateLod(camera.position.x, camera.position.z);
      }
      cityWorld.signals.update(dt);
      cityTraffic.update(dt, trafficAnchor, {
        enabled: settings.trafficEnabled,
        density: settings.trafficDensity,
        initial: cityInitialTraffic
      });
      audio.setCityAmbience(true, currentWeatherKey === 'night');
      if (state.cityHornTimer <= 0) {
        for (const av of cityTraffic.pool) {
          if (!av.active || av.waitTimer <= 0.5) continue;
          const dx = av.worldX - state.x;
          const dz = av.worldZ - state.z;
          if (Math.hypot(dx, dz) < 45) {
            audio.hornAt(dx, dz);
            state.cityHornTimer = 8 + Math.random() * 7;
            break;
          }
        }
      }
      cityInitialTraffic = false;
      cityNav.update(dt, player);
      if (realWorld) realWorld.update(dt, player);
      if (cityMissions) cityMissions.update(dt);

      // Red-light enforcement at signalised junctions
      cityRedLightCooldown = Math.max(0, cityRedLightCooldown - dt);
      // A jump of more than 15 m in one frame is a respawn/teleport, not a car crossing the line
      const jumped = Math.hypot(state.x - cityPrevPos.x, state.z - cityPrevPos.z) > 15;
      const violation = jumped ? null : cityWorld.signals.checkRedLight(cityPrevPos.x, cityPrevPos.z, state.x, state.z);
      cityPrevPos.x = state.x;
      cityPrevPos.z = state.z;
      if (violation && cityRedLightCooldown <= 0) {
        cityRedLightCooldown = 6;
        const where = violation.node.name || 'the junction';
        if (cityMissions) cityMissions.onRedLight(where);
        if (settings.policePursuitEnabled) {
          state.pursuitTimer = 12.0;
          showEventToast(`Red light jumped at ${where}! Traffic police pursuit!`, 'bg-rose-500');
        } else {
          showEventToast(`Red light jumped at ${where}`, 'bg-rose-500');
        }
      }

      // Police cruiser follows the player through the network
      if (state.pursuitTimer > 0 && settings.policePursuitEnabled) {
        state.pursuitTimer = Math.max(0, state.pursuitTimer - dt);
        policeGroup.visible = true;
        const back = 11 + Math.sin(performance.now() * 0.0013) * 1.5;
        const tx = state.x + Math.sin(state.yaw) * back;
        const tz = state.z + Math.cos(state.yaw) * back;
        const k = Math.min(1, dt * 3.5);
        policeGroup.position.x += (tx - policeGroup.position.x) * k;
        policeGroup.position.z += (tz - policeGroup.position.z) * k;
        policeGroup.position.y = state.y;
        policeGroup.rotation.y = state.yaw;
        const flash = Math.floor(performance.now() * 0.012) % 2 === 0;
        sirenRedMat.color.setHex(flash ? 0xff1e42 : 0x450a0a);
        sirenBlueMat.color.setHex(!flash ? 0x38bdf8 : 0x082f49);
      } else {
        policeGroup.visible = false;
        policeGroup.position.set(state.x, state.y, state.z + 40);
      }
    }

    function updateAmbientTraffic(dt) {
      const lType = BIOMES[currentBiomeKey].lahoreType;
      if (state.hornYieldTimer > 0) {
        state.hornYieldTimer = Math.max(0, state.hornYieldTimer - dt);
      }
      if (isCityMode() && cityTraffic) {
        updateCityTraffic(dt);
        return;
      }

      updateTrafficSignals(performance.now());
      MellowVehicleSystems.updateTraffic(ambientVehicles, dt, {
        enabled: settings.trafficEnabled && Boolean(lType),
        freeDrive: settings.freeDrive,
        density: settings.trafficDensity,
        routeType: lType,
        roadWidth: getRoadWidth(),
        playerZ: state.z,
        playerSpeed: state.speed,
        getRoadCenterAtZ,
        getRoadTangentAtZ,
        getPedestrianSlowFactor: pedestrianSystem
          ? (x, z, radius) => pedestrianSystem.getTrafficSlowFactor(x, z, radius)
          : null,
        hornYieldTimer: state.hornYieldTimer,
        signalZ: activeTrafficSignalZ,
        signalPhase: activeTrafficSignalPhase
      });

      // Animated Orange Line Metro Train on Mall Road
      const isMall = lType === 'mall' && !settings.freeDrive;
      orangeTrainGroup.visible = isMall;
      if (isMall) {
        orangeTrainRelZ += 28 * dt;
        if (orangeTrainRelZ > 140) orangeTrainRelZ = -260;
        const tz = state.z + orangeTrainRelZ;
        const trc = getRoadCenterAtZ(tz);
        const ttang = getRoadTangentAtZ(tz);
        const trackX = trc.x - (getShoulderWidth() * 0.5 + 3.8);
        orangeTrainGroup.position.set(trackX, trc.y + 10.3, tz);
        orangeTrainGroup.rotation.y = ttang.yaw;
      }

      // Police Pursuit Cruiser
      if (state.pursuitTimer > 0 && settings.policePursuitEnabled) {
        state.pursuitTimer = Math.max(0, state.pursuitTimer - dt);
        policeGroup.visible = true;
        const targetPoliceZ = state.z + 11.5;
        state.policeZ = THREE.MathUtils.lerp(state.policeZ, targetPoliceZ, Math.min(1, dt * 3.5));
        const prc = getRoadCenterAtZ(state.policeZ);
        const ptang = getRoadTangentAtZ(state.policeZ);
        policeGroup.position.set(prc.x + Math.sin(performance.now() * 0.004) * 1.8, prc.y, state.policeZ);
        policeGroup.rotation.y = ptang.yaw;

        const flash = Math.floor(performance.now() * 0.012) % 2 === 0;
        sirenRedMat.color.setHex(flash ? 0xff1e42 : 0x450a0a);
        sirenBlueMat.color.setHex(!flash ? 0x38bdf8 : 0x082f49);
      } else {
        policeGroup.visible = false;
        state.policeZ = state.z + 45;
      }
    }

    function applyWeather(weatherKey) {
      currentWeatherKey = weatherKey;
      const w = WEATHERS[weatherKey] || WEATHERS.clear;
      if (renderFx) {
        renderFx.setWeather(weatherKey, w);
        if (cityMaterials) cityMaterials.setWeather(weatherKey, renderer.toneMappingExposure);
        if (realWorld && realWorld.setNight) realWorld.setNight(weatherKey === 'night' ? 0.7 : weatherKey === 'golden' ? 0.14 : weatherKey === 'rain' || weatherKey === 'mist' ? 0.22 : 0.08);
      } else {
        updateSkyGradient(w.skyTop, w.skyBottom);
        scene.fog.color.setHex(w.fogColor);
        scene.fog.density = w.fogDensity;
        sunLight.color.setHex(w.sunColor);
        sunLight.intensity = w.sunIntensity;
        hemiLight.color.setHex(w.hemiSky);
        hemiLight.groundColor.setHex(w.hemiGround);
        hemiLight.intensity = w.hemiIntensity;
      }

      roadMat.roughness = weatherKey === 'rain' ? 0.32 : 0.88;
      roadMat.metalness = weatherKey === 'rain' ? 0.18 : 0.03;
      waterMat.roughness = weatherKey === 'rain' ? 0.1 : 0.2;

      const useHeadlights = settings.headlightMode === 'auto'
        ? w.headlights
        : settings.headlightMode !== 'off';
      const beamIntensity = settings.headlightMode === 'high' ? 220 : 130;
      headSpotL.intensity = useHeadlights ? beamIntensity : 0;
      headSpotR.intensity = useHeadlights ? beamIntensity : 0;
      headSpotL.distance = settings.headlightMode === 'high' ? 95 : 70;
      headSpotR.distance = settings.headlightMode === 'high' ? 95 : 70;
      headLightMat.color.setHex(useHeadlights ? 0xffffff : 0xfef9c3);
      streetLampBulbMat.color.setHex(useHeadlights ? 0xfef08a : 0x64748b);
      fairyLightBulbMat.color.setHex(useHeadlights ? 0xfde047 : 0xd97706);

      document.querySelectorAll('.weather-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.weather === weatherKey);
      });
    }

    function applyBiome(biomeKey) {
      const nextMap = BIOMES[biomeKey].lahoreType === 'city' ? BIOMES[biomeKey].cityMap || null : undefined;
      if (cityWorld && nextMap !== undefined && nextMap !== cityWorldMapKey) {
        // A different city map: start fresh rather than keep two cities in memory
        try {
          sessionStorage.setItem('mellowMilesRoute', biomeKey);
          sessionStorage.setItem('mellowMilesSkipWelcome', '1');
        } catch (e) { /* private mode */ }
        location.reload();
        return;
      }
      if (nextMap) loadCityMap(nextMap);
      if (nextMap && !cityMaps[nextMap]) showEventToast('Loading the real Mall Road map…', 'bg-sky-400');
      const wasCity = BIOMES[currentBiomeKey] && BIOMES[currentBiomeKey].lahoreType === 'city';
      currentBiomeKey = biomeKey;
      const b = BIOMES[biomeKey];
      if (pedestrianSystem) pedestrianSystem.setRoute(b.lahoreType || null);
      else maybeInitPedestrians();
      roadMat.color.setHex(b.roadColor);
      shoulderMat.color.setHex(b.shoulderColor);
      lineMat.color.setHex(b.lineColor);
      edgeLineMat.color.setHex(b.edgeLineColor);
      groundMat.color.setHex(b.groundColor);
      groundAltMat.color.setHex(b.groundAltColor);
      mountainMat.color.setHex(b.mountainColor);
      snowCapMat.color.setHex(b.snowCapColor);
      trunkMat.color.setHex(b.treeTrunk);
      document.getElementById('minimap-route-title').textContent = b.name.replace(/^[^:]+:\s*/, '');
      document.getElementById('minimap-osm-credit').classList.toggle('hidden', !b.cityMap);
      const countryLabel = document.getElementById('current-country-label');
      if (countryLabel) {
        countryLabel.textContent = `${b.country || 'Pakistan'} • ${b.city || 'Lahore'}`;
      }
      document.querySelectorAll('.biome-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.biome === biomeKey);
      });

      if (b.defaultWeather) {
        applyWeather(b.defaultWeather);
      }

      clearAllChunks();
      if (isCityBiome()) {
        updateChunks(state.z);
        placeCarAtCitySpawn();
      } else {
        if (cityActive) setCityActive(false);
        if (wasCity) {
          state.x = 0;
          state.z = 0;
          state.y = 0;
        }
        resetCarToRoad();
        updateChunks(state.z);
      }
    }

    function resetCarToRoad() {
      if (isCityMode()) {
        const pose = cityWorld.resetPose(state.x, state.z, state.y, state.yaw);
        if (pose) {
          state.x = pose.x;
          state.z = pose.z;
          state.y = pose.y;
          state.lastGroundY = pose.y;
          state.yaw = pose.yaw;
          state.fallVel = 0;
          state.yawRate = 0;
          state.vx = 0;
          state.vz = 0;
          state.speed = 0;
          state.roll = 0;
          state.pitch = 0;
          state.driftScore = 0;
          state.isDrifting = false;
          cityPrevPos.x = state.x;
          cityPrevPos.z = state.z;
          state.camSnap = true;
          return;
        }
      }
      const rc = getRoadCenterAtZ(state.z);
      const tang = getRoadTangentAtZ(state.z);
      state.x = rc.x;
      state.y = rc.y;
      state.lastGroundY = rc.y;
      state.yaw = tang.yaw;
      state.yawRate = 0;
      state.vx = 0;
      state.vz = 0;
      state.speed = 0;
      state.roll = 0;
      state.pitch = 0;
      state.driftScore = 0;
      state.isDrifting = false;
    }

    function setCruiseControl(enabled) {
      state.cruiseControl = enabled;
      if (enabled) {
        state.cruiseTargetSpeed = Math.max(18, Math.abs(state.speed));
      }
      const label = document.getElementById('cruise-state');
      label.textContent = enabled ? 'ON' : 'OFF';
      label.className = enabled ? 'text-emerald-300 font-semibold' : '';
      document.getElementById('btn-cruise').setAttribute('aria-pressed', String(enabled));
    }

    function cycleCameraMode() {
      cameraModeIndex = (cameraModeIndex + 1) % CAMERA_MODES.length;
      document.getElementById('camera-label').textContent = CAMERA_MODES[cameraModeIndex];
    }

    const VEHICLE_ORDER = ['coupe', 'hypercar', 'bugatti_chiron', 'ev_supercar', 'rickshaw', 'truck', 'suv'];
    function cycleVehicle() {
      const nextIdx = (VEHICLE_ORDER.indexOf(currentVehicleKey) + 1) % VEHICLE_ORDER.length;
      buildPlayerVehicle(VEHICLE_ORDER[nextIdx]);
      savePlayerProgress();
    }

    // LocalStorage Persistence for Garage, Chai Count, PKR Balance & Best Time-Trial
    function savePlayerProgress() {
      try {
        localStorage.setItem('mellowMilesSave', JSON.stringify({
          vehicle: currentVehicleKey,
          customPaint: settings.customPaint,
          underglowColor: settings.underglowColor,
          chaiCount: state.chaiCount,
          pkrBalance: state.pkrBalance,
          ttBestTime: state.ttBestTime
        }));
      } catch (e) {}
    }

    function loadPlayerProgress() {
      try {
        const raw = localStorage.getItem('mellowMilesSave');
        if (!raw) return;
        const data = JSON.parse(raw);
        if (data.customPaint) settings.customPaint = data.customPaint;
        if (data.underglowColor) settings.underglowColor = data.underglowColor;
        if (typeof data.chaiCount === 'number') {
          state.chaiCount = data.chaiCount;
          document.getElementById('hud-chai').textContent = state.chaiCount;
        }
        if (typeof data.pkrBalance === 'number') {
          state.pkrBalance = data.pkrBalance;
          document.getElementById('hud-pkr').textContent = state.pkrBalance;
        }
        if (typeof data.ttBestTime === 'number') {
          state.ttBestTime = data.ttBestTime;
        }
        if (data.vehicle && VEHICLES[data.vehicle]) {
          buildPlayerVehicle(data.vehicle);
        }
      } catch (e) {}
    }

    // Event Bindings
    let userPaused = false;
    const pauseModal = document.getElementById('pause-modal');
    function setPaused(paused, showOverlay = true) {
      userPaused = paused;
      ['forward', 'backward', 'left', 'right', 'nitro', 'drift', 'brake'].forEach(key => { keys[key] = false; });
      pauseModal.classList.toggle('hidden', !(paused && showOverlay));
      pauseModal.setAttribute('aria-hidden', String(!(paused && showOverlay)));
      document.body.classList.toggle('drive-paused', paused);

      if (paused && showOverlay) {
        const route = document.getElementById('active-route-label')?.textContent.trim();
        const vehicle = Array.from(document.querySelectorAll('#vehicle-bar [data-vehicle]'))
          .find(button => button.dataset.vehicle === currentVehicleKey);
        document.getElementById('pause-route').textContent = route || 'Current route';
        document.getElementById('pause-vehicle').textContent = vehicle?.textContent.trim() || currentVehicleKey;
      }
    }

    function hasVisibleUiModal() {
      return ['settings-modal', 'map3d-modal', 'worldmap-modal', 'city-nav-picker', 'mm-board', 'mm-result']
        .some(id => {
          const modal = document.getElementById(id);
          return modal && !modal.classList.contains('hidden');
        });
    }

    function handleEscape() {
      const missionBoard = document.getElementById('mm-board');
      if (missionBoard && !missionBoard.classList.contains('hidden') && cityMissions) {
        cityMissions.closeBoard();
        return;
      }
      const missionResult = document.getElementById('mm-result');
      if (missionResult && !missionResult.classList.contains('hidden')) {
        missionResult.classList.add('hidden');
        return;
      }
      const cityPicker = document.getElementById('city-nav-picker');
      if (cityPicker && !cityPicker.classList.contains('hidden')) {
        cityPicker.classList.add('hidden');
        return;
      }
      if (isWorldMapOpen) {
        toggleWorldMap(false);
        return;
      }
      if (is3DMapOpen) {
        toggle3DMap(false);
        return;
      }
      if (!settingsModal.classList.contains('hidden')) {
        toggleSettingsModal(false);
        return;
      }
      if (!pauseModal.classList.contains('hidden')) {
        setPaused(false);
        return;
      }
      if (!document.body.classList.contains('menu-active')) setPaused(true);
    }

    // Kick off the deferred AI-traffic GLBs once the city has rendered and the welcome screen
    // is usable. Loading them earlier competes with the map/city download on the critical path.
    function maybeLoadTrafficModels() {
      if (!trafficModels || !pendingTrafficModelEntries) return;
      const entries = pendingTrafficModelEntries;
      pendingTrafficModelEntries = null;
      trafficModels.setEntries(entries);
    }

    // Starts the optional upgrades once the welcome screen is gone. The city, traffic and car all
    // begin from their cheap procedural versions, then these fill in a step at a time so the first
    // frames of driving (and the Start click itself) stay responsive.
    let deferredAssetsStarted = false;
    function startDeferredAssets() {
      if (deferredAssetsStarted) return;
      deferredAssetsStarted = true;
      initCityPhysics();                       // async import + wasm init, never blocks the click
      setTimeout(initCityMaterials, 100);      // photographic surfaces/facades, chunked per frame
      setTimeout(enableVehicleModels, 400);    // swap the box car for the real GLB
      setTimeout(maybeInitPedestrians, 900);
      setTimeout(maybeLoadTrafficModels, 1600);
    }

    // While the welcome screen is up, download (but don't decode or upload) what Start Driving
    // needs: the physics chunk, the city textures and the player's car. Low priority, after the
    // city has painted, so it never competes with first paint; Start then reads from the cache.
    let driveAssetsPrefetched = false;
    function prefetchDriveAssets() {
      if (driveAssetsPrefetched || deferredAssetsStarted) return;
      driveAssetsPrefetched = true;
      const urls = window.MellowCityMaterials && window.MellowCityMaterials.prefetchUrls
        ? window.MellowCityMaterials.prefetchUrls() : [];
      const car = window.MellowVehicles && window.MellowVehicles.CATALOG[currentVehicleKey];
      if (car) urls.push('./assets/models/vehicles/' + car.file);
      urls.forEach(url => fetch(url, { priority: 'low' }).catch(() => {}));
      import('./city-physics.js').catch(() => {});
    }
    const schedulePrefetch = () => setTimeout(() => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetchDriveAssets, { timeout: 2000 });
      else prefetchDriveAssets();
    }, 2500);
    if (document.readyState === 'complete') schedulePrefetch();
    else window.addEventListener('load', schedulePrefetch, { once: true });

    // ---- Landing tour (src/attract-mode.js): a drone flight over the real city behind the start screen
    let attract = null;
    let introSwoop = null;
    const swoopPos = new THREE.Vector3(), swoopLook = new THREE.Vector3();
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fmtCoord = (v, pos, neg) => `${Math.abs(v).toFixed(4)}° ${v >= 0 ? pos : neg}`;
    function startAttract() {
      if (!window.MellowAttract || !isCityMode() || !cityWorld.map || !realWorld) return;
      if (!document.body.classList.contains('menu-active')) return;
      if (!attract) {
        attract = window.MellowAttract.create({
          camera,
          world: cityWorld,
          renderFx,
          realWorld,
          reducedMotion,
          fadeEl: document.getElementById('attract-fade'),
          onCaption: c => {
            const place = document.getElementById('attract-place');
            const street = document.getElementById('attract-street');
            const caption = document.getElementById('attract-caption');
            if (!place) return;
            place.textContent = c.name;
            street.textContent = c.street;
            street.hidden = !c.street;
            caption.classList.remove('is-new');
            void caption.offsetWidth;   // restart the caption's entrance
            caption.classList.add('is-new');
          },
          onCoords: ([lat, lon]) => {
            const el = document.getElementById('attract-coords');
            if (el) el.textContent = `${fmtCoord(lat, 'N', 'S')}   ${fmtCoord(lon, 'E', 'W')}`;
          }
        });
      }
      document.body.classList.add('attract-on');
      if (realWorld.pins) realWorld.pins.visible = false;   // the caption names the place; no map diamonds
      cityInitialTraffic = true;   // seed traffic around the first landmark
      attract.start();
    }
    function stopAttractIntoDrive() {
      if (!attract || !attract.active) return false;
      attract.setFade(true);
      attract.stop();
      document.body.classList.remove('attract-on');
      if (realWorld && realWorld.pins) realWorld.pins.visible = true;
      cityInitialTraffic = true;   // traffic comes back to the car
      state.camSnap = true;
      // let the streets around the car build behind the fade, then descend to the car
      const t0 = performance.now();
      const wait = () => {
        const st = cityWorld && cityWorld.tileStats ? cityWorld.tileStats() : null;
        const elapsed = performance.now() - t0;
        if (!st || (st.building === null && elapsed > 450) || elapsed > 2500) {
          // start high above and behind the car, looking down at it
          const back = 120, up = 75;
          introSwoop = reducedMotion ? null : {
            t: 0,
            dur: 2.8,
            from: new THREE.Vector3(state.x + Math.sin(state.yaw) * back, state.y + up, state.z + Math.cos(state.yaw) * back),
            fromLook: new THREE.Vector3(state.x - Math.sin(state.yaw) * 30, state.y, state.z - Math.cos(state.yaw) * 30)
          };
          attract.setFade(false);
        } else {
          requestAnimationFrame(wait);
        }
      };
      setTimeout(wait, 380);
      return true;
    }

    function startDriving() {
      if (document.getElementById('btn-start').dataset.retry) { location.reload(); return; }
      stopAttractIntoDrive();
      setPaused(false);
      const welcome = document.getElementById('welcome-modal');
      welcome.classList.add('hidden');
      welcome.inert = true;
      welcome.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('menu-active');
      if (!audio.enabled) {
        audio.toggle();
        document.getElementById('icon-audio-off').classList.add('hidden');
        document.getElementById('icon-audio-on').classList.remove('hidden');
      }
      startDeferredAssets();
    }
    document.getElementById('btn-start').addEventListener('click', startDriving);
    document.getElementById('btn-start-fictional').addEventListener('click', () => {
      delete document.getElementById('btn-start').dataset.retry; // fictional city needs no map download
      startDriving();
      applyBiome('lahore_city');
    });
    // Start screen: the city switch reloads into the other city's tour; "More drives" starts a route
    const LANDING_CITIES = {
      lahore_centre: { title: 'Lahore', lede: '18,027 buildings from the real map, from Mall Road to the walled city. Pick a place and drive there.' },
      nyc_times_square: { title: 'New York', lede: '10,075 buildings at their real heights, from Times Square to the Empire State Building. Traffic keeps right.' }
    };
    function syncLandingCity() {
      const info = LANDING_CITIES[currentBiomeKey];
      document.querySelectorAll('[data-landing-city]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.landingCity === currentBiomeKey));
      });
      document.getElementById('welcome-title').textContent = info ? info.title : BIOMES[currentBiomeKey].city || 'Mellow Miles';
      document.getElementById('landing-lede').textContent = info ? info.lede : BIOMES[currentBiomeKey].name;
    }
    document.querySelectorAll('[data-landing-city]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.landingCity;
        if (key === currentBiomeKey) return;
        try { sessionStorage.setItem('mellowMilesRoute', key); } catch (e) { /* private mode */ }
        if (attract) attract.setFade(true);
        setTimeout(() => location.reload(), 320);
      });
    });
    document.querySelectorAll('[data-landing-drive]').forEach(btn => {
      btn.addEventListener('click', () => {
        delete document.getElementById('btn-start').dataset.retry;
        startDriving();
        applyBiome(btn.dataset.landingDrive);
      });
    });
    document.getElementById('btn-pause').addEventListener('click', () => {
      if (!userPaused && !hasVisibleUiModal() && !document.body.classList.contains('menu-active')) setPaused(true);
    });
    document.getElementById('btn-pause-resume').addEventListener('click', () => setPaused(false));
    document.getElementById('btn-pause-garage').addEventListener('click', () => toggleSettingsModal(true));
    document.getElementById('btn-pause-world').addEventListener('click', () => toggleWorldMap(true));
    document.getElementById('btn-pause-map').addEventListener('click', () => toggle3DMap(true));
    document.getElementById('btn-pause-reset').addEventListener('click', resetCarToRoad);
    document.getElementById('btn-pause-mainmenu').addEventListener('click', () => {
      setPaused(true, false);
      const welcome = document.getElementById('welcome-modal');
      welcome.classList.remove('hidden');
      welcome.inert = false;
      welcome.setAttribute('aria-hidden', 'false');
      document.body.classList.add('menu-active');
      startAttract();
    });

    document.getElementById('btn-audio').addEventListener('click', () => {
      const on = audio.toggle();
      document.getElementById('icon-audio-off').classList.toggle('hidden', on);
      document.getElementById('icon-audio-on').classList.toggle('hidden', !on);
    });

    document.getElementById('btn-horn').addEventListener('click', () => {
      audio.honk(currentVehicleKey);
      state.hornYieldTimer = 2.5;
    });

    document.getElementById('btn-mission').addEventListener('click', () => {
      startDeliveryMission();
    });

    document.querySelectorAll('.biome-btn').forEach(btn => {
      btn.addEventListener('click', () => applyBiome(btn.dataset.biome));
    });
    document.querySelectorAll('.weather-btn').forEach(btn => {
      btn.addEventListener('click', () => applyWeather(btn.dataset.weather));
    });
    document.querySelectorAll('.vehicle-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        buildPlayerVehicle(btn.dataset.vehicle);
        savePlayerProgress();
      });
    });

    document.getElementById('btn-camera').addEventListener('click', cycleCameraMode);
    const btnWorldMap = document.getElementById('btn-worldmap');
    if (btnWorldMap) btnWorldMap.addEventListener('click', () => toggleWorldMap());
    const closeWorldMap = document.getElementById('close-worldmap');
    if (closeWorldMap) closeWorldMap.addEventListener('click', () => toggleWorldMap(false));
    document.getElementById('btn-3dmap').addEventListener('click', () => toggle3DMap());
    document.getElementById('minimap-panel').addEventListener('click', () => toggle3DMap());
    document.getElementById('close-3dmap').addEventListener('click', () => toggle3DMap(false));
    document.getElementById('btn-reset').addEventListener('click', resetCarToRoad);
    document.getElementById('btn-cruise').addEventListener('click', () => setCruiseControl(!state.cruiseControl));

    // Settings Modal, Garage Paint, Radio & Photo Mode Listeners
    const settingsModal = document.getElementById('settings-modal');
    // Logbook: open the settings sheet on its Logbook tab; "Guide me" sets the GPS to a place
    function openLogbook() {
      if (!logbook) return;
      toggleSettingsModal(true);
      const tab = document.querySelector('#settings-modal [data-tab="logbook"]');
      if (tab) tab.click();
    }
    function guideToPlace(name) {
      if (!cityNav || !cityWorld) return;
      const poi = cityWorld.network.pois.find(p => p.name === name);
      if (!poi) return;
      cityNav.setDestination(poi, null, cityPlayer());
      toggleSettingsModal(false);
      showEventToast(logbook && logbook.isFound(name) ? `GPS set to ${name}` : 'GPS set to a hidden place. Follow the route and watch for its sign.', 'bg-amber-400');
    }
    document.getElementById('btn-logbook')?.addEventListener('click', openLogbook);
    document.querySelector('#settings-modal [data-tab="logbook"]')?.addEventListener('click', () => { if (logbook) logbook.render(); });

    function toggleSettingsModal(forceState) {
      const next = typeof forceState === 'boolean' ? forceState : settingsModal.classList.contains('hidden');
      const wasOpen = !settingsModal.classList.contains('hidden');
      settingsModal.classList.toggle('hidden', !next);
      const welcomeModal = document.getElementById('welcome-modal');
      const welcomeIsBackground = next && document.body.classList.contains('menu-active');
      welcomeModal.inert = welcomeIsBackground;
      welcomeModal.setAttribute('aria-hidden', String(welcomeIsBackground));
      settingsModal.setAttribute('aria-hidden', String(!next));
      if (next) {
        document.getElementById('close-settings').focus();
      } else if (wasOpen && document.body.classList.contains('menu-active')) {
        document.getElementById('btn-welcome-settings').focus();
      }
    }

    function togglePhotoMode(forceState) {
      settings.photoMode = typeof forceState === 'boolean' ? forceState : !settings.photoMode;
      const hide = settings.photoMode;
      document.querySelector('header').classList.toggle('hidden', hide);
      document.getElementById('bottom-hud').classList.toggle('hidden', hide);
      document.getElementById('minimap-panel').classList.toggle('hidden', hide);
      document.getElementById('mission-hud').classList.toggle('hidden', hide);
      document.getElementById('btn-exit-photomode').classList.toggle('hidden', !hide);
      if (hide) toggleSettingsModal(false);
    }

    document.getElementById('btn-settings').addEventListener('click', () => toggleSettingsModal());
    document.getElementById('btn-welcome-settings').addEventListener('click', () => {
      document.getElementById('btn-settings').click();
    });
    document.getElementById('close-settings').addEventListener('click', () => toggleSettingsModal(false));
    document.getElementById('btn-photomode').addEventListener('click', () => togglePhotoMode(true));
    document.getElementById('btn-exit-photomode').addEventListener('click', () => togglePhotoMode(false));

    document.getElementById('opt-freedrive').addEventListener('change', e => {
      settings.freeDrive = e.target.checked;
      if (pedestrianSystem) pedestrianSystem.setRoute(BIOMES[currentBiomeKey].lahoreType || null);
      else maybeInitPedestrians();
      clearAllChunks();
      updateChunks(state.z);
    });
    document.getElementById('opt-traffic').addEventListener('change', e => {
      settings.trafficEnabled = e.target.checked;
    });
    document.getElementById('opt-traffic-density').addEventListener('input', e => {
      const density = Number(e.target.value);
      settings.trafficDensity = density / 100;
      const level = density <= 40 ? 'Low' : density <= 65 ? 'Medium' : density <= 85 ? 'High' : 'Very High';
      document.getElementById('traffic-density-label').textContent = `${level} · ${density}%`;
    });
    document.getElementById('opt-pedestrian-density').addEventListener('change', e => {
      settings.pedestrianDensity = e.target.value;
      if (pedestrianSystem) pedestrianSystem.setDensity(settings.pedestrianDensity);
    });
    document.getElementById('opt-flames').addEventListener('change', e => {
      settings.exhaustFlames = e.target.checked;
    });
    document.getElementById('opt-collisions').addEventListener('change', e => {
      settings.collisionsEnabled = e.target.checked;
    });
    document.getElementById('opt-timetrial').addEventListener('change', e => {
      settings.timeTrialEnabled = e.target.checked;
      if (settings.timeTrialEnabled) {
        state.ttStartTime = performance.now();
        state.ttStartDist = state.distanceMeters;
      }
    });
    const graphicsSelect = document.getElementById('opt-graphics');
    if (graphicsSelect && renderFx) {
      graphicsSelect.value = renderFx.quality;
      graphicsSelect.addEventListener('change', e => {
        renderFx.setQuality(e.target.value);
        showEventToast(`Graphics: ${e.target.value}`, 'bg-sky-400');
      });
      renderFx.onAutoQuality = q => {
        graphicsSelect.value = q;
        showEventToast(`Graphics lowered to ${q} for smoother driving (Settings to change)`, 'bg-sky-400');
      };
    }
    document.getElementById('opt-realistic').addEventListener('change', e => {
      settings.realisticDriving = e.target.checked;
      showEventToast(settings.realisticDriving ? 'Realistic driving on' : 'Arcade driving on', 'bg-emerald-400');
    });
    document.getElementById('opt-police').addEventListener('change', e => {
      settings.policePursuitEnabled = e.target.checked;
      if (!settings.policePursuitEnabled) state.pursuitTimer = 0;
    });
    document.getElementById('opt-headlight-mode').addEventListener('change', e => {
      settings.headlightMode = e.target.value;
      applyWeather(currentWeatherKey);
    });
    document.getElementById('opt-indicator-mode').addEventListener('change', e => {
      settings.indicatorMode = e.target.value;
    });
    document.getElementById('opt-audio-volume').addEventListener('input', e => {
      const volume = Number(e.target.value);
      audio.setVolume(volume / 100);
      document.getElementById('audio-volume-label').textContent = `${volume}%`;
    });
    document.getElementById('btn-repair-vehicle').addEventListener('click', repairVehicle);

    document.querySelectorAll('.paint-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        settings.customPaint = btn.dataset.paint;
        buildPlayerVehicle(currentVehicleKey);
        savePlayerProgress();
      });
    });

    document.querySelectorAll('.glow-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        settings.underglowColor = btn.dataset.glow;
        buildPlayerVehicle(currentVehicleKey);
        savePlayerProgress();
      });
    });

    document.querySelectorAll('.radio-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.radio;
        document.querySelectorAll('.radio-btn').forEach(b => b.classList.toggle('active', b === btn));
        audio.setRadio(mode);
      });
    });

    // Real 3D Model (.GLB / .GLTF) Preset, URL & File Upload Handlers
    document.querySelectorAll('.glb-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const url = btn.dataset.glbPreset;
        loadRealGLBVehicle(url, btn.textContent.trim(), 0);
        toggleSettingsModal(false);
      });
    });

    document.getElementById('btn-load-glb-url').addEventListener('click', () => {
      const url = document.getElementById('glb-url-input').value.trim();
      if (!url) {
        showEventToast('Please paste a valid .glb or .gltf URL', 'bg-amber-400');
        return;
      }
      loadRealGLBVehicle(url, 'Custom URL 3D Model', 0);
      toggleSettingsModal(false);
    });

    document.getElementById('glb-file-input').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const blobUrl = URL.createObjectURL(file);
      loadRealGLBVehicle(blobUrl, file.name, 0);
      toggleSettingsModal(false);
    });

    let toastTimeout = null;
    function showEventToast(msg, dotClass = 'bg-amber-400') {
      const el = document.getElementById('event-toast');
      const dot = document.getElementById('event-toast-dot');
      const txt = document.getElementById('event-toast-text');
      if (!el) return;
      dot.className = 'w-2 h-2 rounded-full animate-ping ' + dotClass;
      txt.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => el.classList.add('hidden'), 3600);
    }

    // Touch Pedals
    const bindTouch = (id, keyName) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('pointerdown', e => { e.preventDefault(); keys[keyName] = true; });
      el.addEventListener('pointerup', () => { keys[keyName] = false; });
      el.addEventListener('pointerleave', () => { keys[keyName] = false; });
      el.addEventListener('pointercancel', () => { keys[keyName] = false; });
    };
    bindTouch('touch-left', 'left');
    bindTouch('touch-right', 'right');
    bindTouch('touch-drift', 'drift');
    bindTouch('touch-nitro', 'nitro');
    bindTouch('touch-gas', 'forward');
    // S-style brake: firm stop, then reverse when held at a standstill (phones need reverse too)
    bindTouch('touch-brake', 'backward');
    document.getElementById('touch-vehicle')?.addEventListener('click', () => cycleVehicle());

    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        handleEscape();
        return;
      }
      if (userPaused || document.body.classList.contains('menu-active') || hasVisibleUiModal()) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea, [contenteditable="true"]')) return;
      if (k === 'w' || e.key === 'ArrowUp') keys.forward = true;
      if (k === 's' || e.key === 'ArrowDown') keys.backward = true;
      if (k === 'a' || e.key === 'ArrowLeft') keys.left = true;
      if (k === 'd' || e.key === 'ArrowRight') keys.right = true;
      if (k === 'n') keys.nitro = true;
      if (k === 'l' && !e.repeat && !document.body.classList.contains('menu-active')) {
        const sm = document.getElementById('settings-modal');
        const onLogbook = sm && !sm.classList.contains('hidden') && document.querySelector('#settings-modal [data-tab="logbook"].active');
        if (onLogbook) toggleSettingsModal(false); else openLogbook();
      }
      if (k === 'g') {
        audio.honk(currentVehicleKey);
        state.hornYieldTimer = 2.5;
      }
      if (e.key === 'Shift') keys.drift = true;
      if (e.code === 'Space') {
        e.preventDefault();
        keys.brake = true;
      }
      if (k === 'c') setCruiseControl(!state.cruiseControl);
      if (k === 'v') cycleCameraMode();
      if (k === 'b') cycleVehicle();
      if (k === 'm') toggle3DMap();
      if (k === 'o') toggleSettingsModal();
      if (k === 'h') togglePhotoMode();
      if (k === 'r') resetCarToRoad();
      if (k === 'j') openCityPicker();
      if (k === 'k') {
        if (isCityMode() && cityMissions) {
          if (cityMissions.isOpen()) cityMissions.closeBoard();
          else cityMissions.openBoard();
        } else {
          showEventToast('Jobs run on the City Network route', 'bg-sky-400');
        }
      }
    });

    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') keys.forward = false;
      if (k === 's' || e.key === 'ArrowDown') keys.backward = false;
      if (k === 'a' || e.key === 'ArrowLeft') keys.left = false;
      if (k === 'd' || e.key === 'ArrowRight') keys.right = false;
      if (k === 'n') keys.nitro = false;
      if (e.key === 'Shift') keys.drift = false;
      if (e.code === 'Space') keys.brake = false;
    });

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // =========================================================================
    // 13. INITIALIZE WORLD & MAIN ANIMATION LOOP
    // =========================================================================
    // 13. INITIALIZE WORLD & HIGH-SMOOTHNESS SUB-STEPPED ANIMATION LOOP
    // =========================================================================
    const lastHudCache = { speed: -1, gear: '', dist: '', nitro: -1, vehicle: '', rpmLoad: -1, condition: -1 };
    // DOM writes only when the value changes: every mutation makes the Tailwind CDN
    // observer rescan the document, which showed up as frame hitches while driving.
    function setTextIfChanged(el, value) {
      if (!el) return;
      const v = String(value);
      if (el.__lastText !== v) {
        el.__lastText = v;
        el.textContent = v;
      }
    }
    function setHiddenIfChanged(el, hidden) {
      if (!el || el.__lastHidden === hidden) return;
      el.__lastHidden = hidden;
      el.classList.toggle('hidden', hidden);
    }
    let radarFrameCounter = 0;

    // Pedestrian GLBs are ~3.6 MB and only used on the classic Lahore street routes, so build
    // the system lazily after the first streets render. The default Real Mall Road route does
    // not use pedestrians at all, keeping them off the critical download path.
    let bootReady = false, bootFrames = 0, bootWorldAt = 0;
    const PEDESTRIAN_ROUTES = new Set(['androon', 'mall', 'canal', 'mmalam']);
    let pedestriansInitialized = false;
    function maybeInitPedestrians() {
      if (pedestriansInitialized || !bootReady) return;
      const lahoreType = BIOMES[currentBiomeKey].lahoreType || null;
      if (!PEDESTRIAN_ROUTES.has(lahoreType) || settings.freeDrive) return;
      pedestriansInitialized = true;
      if (window.MellowPedestrianSystem && gltfLoader) {
        pedestrianSystem = window.MellowPedestrianSystem.create({
          THREE,
          loader: gltfLoader,
          scene,
          getRoadCenterAtZ,
          getRoadTangentAtZ,
          getRoadWidth,
          getShoulderWidth,
          getTerrainHeightAt,
          getPlayerPosition: () => ({ x: state.x, z: state.z }),
          getTraffic: () => ambientVehicles,
          getObstacles: () => worldObstacles,
          isFreeDrive: () => settings.freeDrive,
          onError: message => showEventToast(message, 'bg-rose-500')
        });
        pedestrianSystem.setDensity(settings.pedestrianDensity);
        pedestrianSystem.setRoute(lahoreType);
      } else {
        console.error('[Mellow Miles pedestrians] Three.js GLTFLoader or pedestrian module is unavailable.');
        showEventToast('Pedestrian system unavailable; check required scripts.', 'bg-rose-500');
      }
    }

    loadPlayerProgress();
    // Players start in Central Lahore 3D (real streets and buildings, streamed in tiles). A route switch that reloads the page comes back
    // to the chosen route without the welcome card; sound starts on the first key or tap.
    let startRoute = 'lahore_centre';
    let skipWelcome = false;
    try {
      const saved = sessionStorage.getItem('mellowMilesRoute');
      if (saved && BIOMES[saved]) startRoute = saved;
      // ?route=<key> opens a route directly (shareable links, e.g. ?route=lahore_centre)
      const urlRoute = new URLSearchParams(location.search).get('route');
      if (!saved && urlRoute && BIOMES[urlRoute]) startRoute = urlRoute;
      skipWelcome = sessionStorage.getItem('mellowMilesSkipWelcome') === '1';
      sessionStorage.removeItem('mellowMilesRoute');
      sessionStorage.removeItem('mellowMilesSkipWelcome');
    } catch (e) { /* private mode */ }
    if (skipWelcome) {
      document.getElementById('welcome-modal').classList.add('hidden');
      const firstInput = () => {
        window.removeEventListener('keydown', firstInput, true);
        window.removeEventListener('pointerdown', firstInput, true);
        startDriving();
      };
      window.addEventListener('keydown', firstInput, true);
      window.addEventListener('pointerdown', firstInput, true);
    }
    applyBiome(startRoute);
    syncLandingCity();

    // First-load indicator: the Start button stays disabled until the chosen streets are built
    // (the real-map routes fetch their map JSON first), then the loading pill disappears.
    function checkBootReady(frameMs) {
      // Compile the upgraded material variants while the welcome screen is still up.
      initCityMaterialController();
      if (bootReady) return;
      const key = wantedCityMap();
      const failed = !!(key && cityMapFailed[key]);
      if (key && !failed && !(cityWorld && cityWorldMapKey === key)) return;
      // Wait for 6 smooth frames in a row (shader compiles and model uploads stall the first
      // second), but never more than 3 s after the streets exist, for slow laptops.
      const now = performance.now();
      if (!bootWorldAt) bootWorldAt = now;
      bootFrames = frameMs < 70 ? bootFrames + 1 : 0;
      if (!failed && bootFrames < 6 && now - bootWorldAt < 3000) return;
      bootReady = true;
      const btn = document.getElementById('btn-start');
      btn.disabled = false;
      document.getElementById('btn-start-spin')?.classList.add('hidden');
      document.getElementById('btn-start-label').textContent = failed ? "Couldn't load the map: tap to retry" : 'Start driving';
      if (failed) {
        btn.dataset.retry = '1';
        document.getElementById('boot-loader-text').textContent = "Couldn't load the map. Check your connection and retry.";
        document.querySelector('#boot-loader .animate-spin')?.classList.add('hidden');
        document.getElementById('welcome-modal').classList.remove('hidden');
      } else {
        document.getElementById('boot-loader')?.classList.add('hidden');
        startAttract();
      }
      // Nothing heavy is started here: the photographic upgrade and real models now begin only
      // after Start Driving, so this click can never queue behind a shader/texture stall.
    }

    let lastTime = performance.now();
    function animate(now) {
      requestAnimationFrame(animate);
      const frameMs = now - lastTime;
      const rawDt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Sub-step physics at up to 120Hz for ultra-smooth steering, suspension & collisions
      const subSteps = rawDt > 0.016 ? 2 : 1;
      const subDt = rawDt / subSteps;
      if (!userPaused) {
        for (let s = 0; s < subSteps; s++) {
          updatePhysics(subDt);
        }

        updateChunks(state.z);
        if (pedestrianSystem) pedestrianSystem.update(rawDt);
        updateAmbientTraffic(rawDt);
        updateMissionState(rawDt);
        updateRainParticles(rawDt);
        updateCamera(rawDt);
      } else if (isCityMode() && cityWorld.updateLod) {
        // Behind the menu or pause screen, keep streaming map tiles in so the city fills in
        menuTileTimer -= rawDt;
        if (menuTileTimer <= 0) {
          menuTileTimer = 0.5;
          cityWorld.updateLod(camera.position.x, camera.position.z);
        }
      }

      // Render side radar at 30Hz to keep main 3D canvas locked at silky 60+ FPS
      radarFrameCounter = (radarFrameCounter + 1) % 2;
      if (radarFrameCounter === 0) {
        renderSideRadar();
      }
      render3DMapFrame();
      renderWorldGlobeFrame(rawDt);

      if (attract && attract.active) attract.update(rawDt);
      if (trafficModels) trafficModels.sync({ headlights: headSpotL.intensity > 0, exposure: renderer.toneMappingExposure });
      if (renderFx) renderFx.render(rawDt);
      else renderer.render(scene, camera);
      checkBootReady(frameMs);
    }

    window.onload = () => {
      lastTime = performance.now();
      requestAnimationFrame(animate);
    };
  })();
