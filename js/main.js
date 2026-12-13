{
  'use strict';

  function init() {
    PIXI.settings.SCALE_MODE = PIXI.SCALE_MODES.NEAREST;
    const app = new PIXI.Application(
      {
        view: document.querySelector("#main-canvas"),
        autoResize: true
      }
    );

    window.addEventListener("beforeunload", function (e) {
      var msg = "\o/";
      (e || window.event).returnValue = msg; //Gecko + IE
      return msg;                            //Webkit, Safari, Chrome
    });


    window.jigglePositions = [];
    window.jiggleVelocities = [];
    window.jiggleForces = [];
  
    window.jiggleStaticFlags = [];
    window.jiggleMovement = [];
  
    window.damping = [];//1.0 / 8; // 1 2 4 8 16 
    window.springiness = [];//1.0 / 16.0; // 0 2 4 8 16 32 回彈力


    let curOnTexX = 0;
    let curOnTexY = 0;

    let bmImage = new Image(); // The base map image
    // Use the embedded data URI when available so the editor also works when
    // index.html is opened from the file system (file:// images would taint
    // the canvases and break getImageData()/WebGL uploads).
    const defaultImages = window.KANTAI_DEFAULT_IMAGES || {};
    const defaultLayerList = (defaultImages.layers && defaultImages.layers.length)
      ? defaultImages.layers
      : [{ baseMap: defaultImages.baseMap, depthMap: defaultImages.depthMap }];
    let bmPath = defaultLayerList[0].baseMap || './f2152.png';

    let bm1Canvas = document.querySelector("#base-map-canvas"); // The canvas containing the base map image
    let bm1Ctx;

    let bm2Canvas, bm2Ctx;                                      // The canvas containing the base map image + mask indicators

    let bm3Canvas, bm3Ctx;                                      // The canvas containing the base map image + mask indicators + cursor


    let bm3Texture;
    let baseMapSprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    baseMapSprite.name = 'baseMapSprite';

    let reverseMapSprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    reverseMapSprite.name = 'reverseMapSprite';


    let container = new PIXI.Container();
    let dummySprite = new PIXI.Sprite.from(PIXI.Texture.WHITE); // Without this, PIXI will over-optimize to skip the shader
    dummySprite.name = 'dummySprite';

    // --- Layer compositing state -------------------------------------
    // Every layer is rendered with displacementFrag into its own screen-sized
    // render texture.  A composite shader then stacks those textures over the
    // purple/grid backdrop.  See the compositor setup further down.
    let layerRenderers = [];
    let activeLayerRT = null;
    let activeRenderContainer = null;
    let activeDummy = null;
    let compositeFilter = null;
    let bgRT = null;
    let bgContainer = null;
    let bgFill = null;
    let bgGrid = null;
    let bgVisible = true;

    // Load base map as buffer
    bmImage.onload = function () {
      bm1Canvas.width = bmImage.width;
      bm1Canvas.height = bmImage.height;
      bm1Ctx = bm1Canvas.getContext('2d');
      bm1Ctx.drawImage(bmImage, 0, 0);
      bm1ImageData = bm1Ctx.getImageData(0, 0, bmImage.width, bmImage.height);

      bm2Canvas = new OffscreenCanvas(bmImage.width, bmImage.height);
      bm2Ctx = bm2Canvas.getContext('2d');
      bm2Ctx.drawImage(bmImage, 0, 0);
      bm2ImageData = bm2Ctx.getImageData(0, 0, bmImage.width, bmImage.height);

      bm3Canvas = new OffscreenCanvas(bmImage.width, bmImage.height);
      bm3Ctx = bm3Canvas.getContext('2d');
      bm3Ctx.drawImage(bmImage, 0, 0);


      bm3Texture = PIXI.Texture.from(bm3Canvas);
      baseMapSprite.texture = bm3Texture;
      reverseMapSprite.texture = bm3Texture;
      needUpdateReverseMapBuffer = true;


      window.displacementFilter.uniforms.baseMap = bmFinalSprite.texture;
      window.offsetFilter.uniforms.baseMap = bm3Texture;


      window.displacementFilter.uniforms.textureWidth = bmImage.width;
      window.displacementFilter.uniforms.textureHeight = bmImage.height;
      window.displacementFilter.uniforms.textureSize = [bmImage.width, bmImage.height];
      window.displacementFilter.uniforms.textureScale = 1.0;


      // After updating baseMap, give it a blank depth map as start
      if (dmImage.src == bmImage.src) {
        let tempCanvas = document.createElement('canvas');
        tempCanvas.width = bmImage.width;
        tempCanvas.height = bmImage.height;
        let tmCtx = tempCanvas.getContext('2d');
        tmCtx.fillStyle = "rgba(127,0,0,1)"; // Everything on the middle plane and mask ID 0
        tmCtx.fillRect(0, 0, bmImage.width, bmImage.height);
        dmImage.src = tempCanvas.toDataURL('image/png');
      }

      resize();
      refreshMaskListPanel(true);
    }
    bmImage.src = bmPath;


    // Load depth map as buffer
    let dmCanvas = document.querySelector("#depth-map-canvas");;
    let dmCtx;
    let dmPath = defaultLayerList[0].depthMap || './f2152_depth.png';
    let dmImage = new Image();
    let dm1Texture = null;
    let dm2Texture = PIXI.Texture.EMPTY;

    let mm2Texture = PIXI.Texture.EMPTY;

    let blueTexture = PIXI.Texture.EMPTY;


    let dm1Sprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    dm1Sprite.name = 'dm1Sprite';

    let dm2Sprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    dm2Sprite.name = 'dm2Sprite';

    let mm2Sprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    mm2Sprite.name = 'mm2Sprite';

    let blueSprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    blueSprite.name = 'blueSprite';

    let maskSprite = new PIXI.Sprite.from(PIXI.Texture.EMPTY);
    maskSprite.name = 'maskSprite';

    dmImage.onload = function () {
      // Switching layers reloads this handler; drop the previous layer's
      // jiggle meshes before building new ones.
      for (const m of [window.jiggledBaseMapMesh, window.jiggledDepthMapMesh,
                       window.jiggledDepthMapRT, window.jiggledBaseMapRT]) {
        if (!m) continue;
        try { app.stage.removeChild(m); } catch (e) { /* not attached */ }
        try { m.destroy({ children: true }); } catch (e) { /* already gone */ }
      }
      window.jiggledBaseMapMesh = null;
      window.jiggledDepthMapMesh = null;
      window.jiggledDepthMapRT = null;
      window.jiggledBaseMapRT = null;

      dmCanvas.width = dmImage.width;
      dmCanvas.height = dmImage.height;
      dmCtx = dmCanvas.getContext('2d');
      dmCtx.globalCompositeOperation = 'source-over';
      dmCtx.globalAlpha = 1;
      dmCtx.drawImage(dmImage, 0, 0);

      if (!dm1Texture) {
        dm1Texture = PIXI.Texture.from(dmCanvas);
      } else {
        dm1Texture.update();
      }
      dm2Texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);


      bmFinalSprite.texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      dmFinalSprite.texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      mmFinalSprite.texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      jmFinalSprite.texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);


      dm1Sprite.texture = dm1Texture; // original opened depth map

      dm2Sprite.texture = dm2Texture;
      maskSprite.texture = dm2Texture;

      mm2Texture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      mm2Sprite.texture = mm2Texture;
      
      blueTexture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      blueSprite.texture = blueTexture;


      window.displacementFilter.uniforms.baseMap = bmFinalSprite.texture;
      window.offsetFilter.uniforms.baseMap = bm3Texture;

      window.displacementFilter.uniforms.displacementMap = dmFinalSprite.texture;
      window.offsetFilter.uniforms.displacementMap = dm2Texture;

      window.displacementFilter.uniforms.jiggleMap = jmFinalSprite.texture;
      window.offsetFilter.uniforms.jiggleMap = dm2Texture; // Not used for offsetFilter


      window.jiggleMeshW = Math.ceil(dmImage.width / 10.0);
      window.jiggleMeshH = Math.ceil(dmImage.height / 10.0);
      window.jiggledBaseMapMesh = new PIXI.SimplePlane(bmFinalSprite.texture, window.jiggleMeshW, window.jiggleMeshH);
      window.jiggledDepthMapMesh = new PIXI.SimplePlane(dm1Texture, window.jiggleMeshW, window.jiggleMeshH);
      window.jiggledBaseMapMesh.scale.set(1, 1);


      // This is the render texture of the jiggled mseh
      window.jiggledDepthMapRT = new PIXI.Sprite(PIXI.RenderTexture.create(dmImage.width, dmImage.height));
      window.jiggledDepthMapRT.visible = false;
      app.stage.addChild(window.jiggledDepthMapRT);

      window.mousex1 = null;
      window.mousey1 = null;
      prepareJiggle(dm1Texture, dm1Texture, dm1Texture);
      window.displacementFilter.uniforms.displacementMap = window.jiggledDepthMapRT.texture;

      window.displacementFilter.uniforms.baseMap = bmFinalSprite.texture;
      
      resize();
      redraw();
      refreshMaskListPanel(true);
    }
    dmImage.src = dmPath;

    // ------------------------------------------------------------------
    // Layer list.  Each entry is one PNG pair: colour+alpha and depth.
    // Entry 0 is the topmost layer and is the one the depth editor edits;
    // every entry is composited bottom-to-top by the compositor.
    // ------------------------------------------------------------------
    const layerListEl = document.getElementById('layer-list');
    const layerAddEl = document.getElementById('layer-add-button');
    const layers = defaultLayerList.map(function (l) {
      return {
        colorSrc: (l && l.baseMap) || './f2152.png',
        depthSrc: (l && l.depthMap) || './f2152_depth.png'
      };
    });
    if (layers.length === 0) {
      layers.push({ colorSrc: bmPath, depthSrc: dmPath });
    }

    function blankLayer() {
      const w = bmImage.naturalWidth || 600;
      const h = bmImage.naturalHeight || 800;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const colorSrc = c.toDataURL('image/png');
      const d = document.createElement('canvas');
      d.width = w;
      d.height = h;
      const dc = d.getContext('2d');
      dc.fillStyle = 'rgba(127,0,0,1)';
      dc.fillRect(0, 0, w, h);
      return { colorSrc, depthSrc: d.toDataURL('image/png') };
    }

    function resetDepthHistory() {
      strokes = [];
      redoList = [];
      for (let k = 0; k < cacheSnapshots.length; k++) {
        cacheSnapshots[k].dm.destroy(true);
        cacheSnapshots[k].mm.destroy(true);
        cacheSnapshots[k].jm.destroy(true);
      }
      cacheSnapshots = [];
    }

    // Keep edits painted on the active depth canvas when it stops being first.
    function captureActiveLayer() {
      if (dmCanvas && dmCanvas.width > 0 && dmCanvas.height > 0) {
        try { layers[0].depthSrc = dmCanvas.toDataURL('image/png'); } catch (e) { /* tainted */ }
      }
    }

    function sameSrc(a, b) {
      if (!a || !b) return false;
      try { return new URL(a, location.href).href === new URL(b, location.href).href; } catch (e) { return a === b; }
    }

    function activateFirstLayer() {
      const L = layers[0];
      if (!L) return;
      const colorChanged = !sameSrc(bmImage.src, L.colorSrc);
      const depthChanged = !sameSrc(dmImage.src, L.depthSrc);
      // The renderer replays cached depth snapshots in redraw(); drop them
      // whenever the active depth changes or the old depth stays on screen.
      if (depthChanged) resetDepthHistory();
      if (colorChanged) bmImage.src = L.colorSrc;
      if (depthChanged) dmImage.src = L.depthSrc;
    }

    function makePreviewRow(index) {
      const L = layers[index];
      const row = document.createElement('div');
      row.className = 'k3d-layer';
      row.dataset.dynamic = '1';
      row.dataset.index = String(index);
      row.innerHTML =
        '<div class="k3d-layer-head">' +
        '<span class="k3d-layer-name">Layer ' + (index + 1) + '</span>' +
        '<span class="k3d-layer-btns">' +
        '<button type="button" data-act="up" title="Move up">&#8593;</button>' +
        '<button type="button" data-act="down"' + (index === layers.length - 1 ? ' disabled' : '') + ' title="Move down">&#8595;</button>' +
        '<button type="button" data-act="delete" title="Delete layer">&#10005;</button>' +
        '</span></div>' +
        '<div class="k3d-layer-thumbs">' +
        '<img class="k3d-thumb" data-part="color" draggable="false">' +
        '<img class="k3d-thumb" data-part="depth" draggable="false">' +
        '</div>';
      row.querySelector('[data-part="color"]').src = L.colorSrc;
      row.querySelector('[data-part="depth"]').src = L.depthSrc;
      return row;
    }

    function renderLayerList() {
      layerListEl.querySelectorAll('[data-dynamic="1"]').forEach(el => el.remove());
      for (let i = 1; i < layers.length; i++) {
        layerListEl.appendChild(makePreviewRow(i));
      }
      const first = layerListEl.querySelector('.k3d-layer[data-index="0"]');
      if (first) {
        first.querySelector('[data-act="down"]').disabled = layers.length < 2;
        first.querySelector('[data-act="delete"]').disabled = layers.length < 2;
      }

      // Keep the per-layer render targets in sync with add/drop/reorder/source
      // changes.  No-op until the compositor has been created.
      rebuildLayerRenderers();
    }

    function setLayerSource(index, part, src) {
      const key = part === 'color' ? 'colorSrc' : 'depthSrc';
      if (index === 0) {
        if (part === 'color') {
          if (!confirm('Changing the base map will reload the depth map with a blank one. Are you sure?')) return;
          resetDepthHistory();
          bmImage.src = src;
          layers[0].colorSrc = src;
          const probe = new Image();
          probe.onload = function () {
            const c = document.createElement('canvas');
            c.width = probe.width;
            c.height = probe.height;
            const ctx = c.getContext('2d');
            ctx.fillStyle = 'rgba(127,0,0,1)';
            ctx.fillRect(0, 0, probe.width, probe.height);
            layers[0].depthSrc = c.toDataURL('image/png');
            dmImage.src = layers[0].depthSrc;
            renderLayerList();
          };
          probe.src = src;
        } else {
          if (!confirm('Changing the depth map will reload it. Are you sure?')) return;
          resetDepthHistory();
          dmImage.src = src;
          layers[0].depthSrc = src;
          renderLayerList();
        }
      } else {
        layers[index][key] = src;
        renderLayerList();
      }
    }

    function moveLayer(from, to) {
      if (to < 0 || to >= layers.length || from === to) return;
      captureActiveLayer();
      const tmp = layers[from];
      layers[from] = layers[to];
      layers[to] = tmp;
      activateFirstLayer();
      renderLayerList();
    }

    function deleteLayer(index) {
      if (layers.length <= 1) return;
      captureActiveLayer();
      layers.splice(index, 1);
      activateFirstLayer();
      renderLayerList();
    }

    function addLayer() {
      if (layers.length >= MAX_COMPOSITE_LAYERS) {
        alert('The editor composites up to ' + MAX_COMPOSITE_LAYERS + ' layers.');
        return;
      }
      captureActiveLayer();
      layers.push(blankLayer());
      renderLayerList();
    }

    layerAddEl.addEventListener('click', addLayer);

    layerListEl.addEventListener('click', function (event) {
      const btn = event.target.closest('button[data-act]');
      if (!btn) return;
      const row = btn.closest('.k3d-layer');
      if (!row) return;
      const index = parseInt(row.dataset.index, 10);
      const act = btn.dataset.act;
      if (act === 'up') moveLayer(index, index - 1);
      else if (act === 'down') moveLayer(index, index + 1);
      else if (act === 'delete') deleteLayer(index);
    });

    layerListEl.addEventListener('dragover', allowDrop);
    layerListEl.addEventListener('dragenter', function (event) {
      const t = event.target.closest('.k3d-thumb');
      if (t) t.classList.add('uk-dragover');
    });
    layerListEl.addEventListener('dragleave', function (event) {
      const t = event.target.closest('.k3d-thumb');
      if (t) t.classList.remove('uk-dragover');
    });
    layerListEl.addEventListener('drop', function (event) {
      event.preventDefault();
      const thumb = event.target.closest('[data-part]');
      if (!thumb) return;
      const row = thumb.closest('.k3d-layer');
      if (!row) return;
      const index = parseInt(row.dataset.index, 10);
      const part = thumb.dataset.part;
      if (!event.dataTransfer.files.length) return;
      if (event.dataTransfer.files.length !== 1) {
        alert('Please only drag one PNG file at a time!');
        return;
      }
      const file = event.dataTransfer.files[0];
      if (!/\.png$/i.test(file.name) && file.type !== 'image/png') {
        alert('Please make sure your file is in PNG format!');
        return;
      }
      const reader = new FileReader();
      reader.onload = function (e) { setLayerSource(index, part, e.target.result); };
      reader.readAsDataURL(file);
    });

    renderLayerList();

    let reverseMapBuffer;

    let needUpdateReverseMapBuffer = true;

    PIXI.DepthPerspectiveFilter = new PIXI.Filter(null, displacementFrag, { displacementMap: PIXI.Texture.EMPTY, baseMap: PIXI.Texture.EMPTY, alphaOnly: 0, pomMode: 0 });
    PIXI.DepthPerspectiveOffsetFilter = new PIXI.Filter(null, displacementFrag, { displacementMap: PIXI.Texture.EMPTY, baseMap: PIXI.Texture.EMPTY, alphaOnly: 0, pomMode: 0 });
    PIXI.DepthPerspectiveFilter.apply = function (filterManager, input, output) {
      this.uniforms.dimensions = {};
      if (input && input.width && input.height) {
        this.uniforms.frameWidth = input.width;
        this.uniforms.frameHeight = input.height;
      }

      this.uniforms.canvasSize = {};
      this.uniforms.canvasSize[0] = app.renderer.width;
      this.uniforms.canvasSize[1] = app.renderer.height;

      if (!this.uniforms.quality) {
        this.uniforms.quality = 1.0;
      }

      if (!this.uniforms.maskColors && maskColor) {
        this.uniforms.maskColors = [];
        for (let i = 0; i < 256; i++) {
          let color = maskColor[i];
          this.uniforms.maskColors.push(1.0 / 255.0 * color.r);
          this.uniforms.maskColors.push(1.0 / 255.0 * color.g);
          this.uniforms.maskColors.push(1.0 / 255.0 * color.b);
        }
      }


      
    
      ////////
      if (window.jiggledBaseMapMesh) {
        var vertices = window.jiggledBaseMapMesh.geometry.buffers[0].data;
        var vertices2 = window.jiggledDepthMapMesh.geometry.buffers[0].data;

        var newMx = window.displacementFilter.uniforms.offset[0];
        var newMy = window.displacementFilter.uniforms.offset[1];

        var baseMap = bm3Texture;
        var depthMap = dm2Texture;
        if (baseMap && baseMap.baseTexture && depthMap && depthMap.baseTexture) {

          window.My2 = window.My;
          window.Mx2 = window.Mx;
          window.My = newMy;
          window.Mx = newMx;
          for (var y = 0; y < window.jiggleMeshH; y++) {
            for (var x = 0; x < window.jiggleMeshW; x++) {
              resetForce(x, y);
            }
          }

          let aX, aY;
          if (window.Mx && window.My && window.Mx2 && window.My2 && newMx != -999999 && window.Mx != -999999 && window.Mx2 != -999999) {
            aX = (window.Mx2 - window.Mx) - (window.Mx - newMx);
            aY = (window.My2 - window.My) - (window.My - newMy);

            for (var y = 0; y < window.jiggleMeshH; y++) {
              for (var x = 0; x < window.jiggleMeshW; x++) {
                var m = window.jiggleMovement[y * window.jiggleMeshW + x];
                window.jiggleForces[y * window.jiggleMeshW + x].x += aX * m * -50;
                window.jiggleForces[y * window.jiggleMeshW + x].y += aY * m * 50;
              }
            }
          }


          for (var y = 0; y < window.jiggleMeshH; y++) {
            for (var x = 0; x < window.jiggleMeshW; x++) {
              if (x != 0) {
                springUpdate(x - 1, y, x, y);
              }
              if (y != 0) {
                springUpdate(x, y - 1, x, y);
              }
            }
          }


          for (var y = 0; y < window.jiggleMeshH; y++) {
            for (var x = 0; x < window.jiggleMeshW; x++) {
              addDampingForce(x, y);
              update(x, y);
            }
          }

          if (isTilting) { // Only preview when user holding right click
            for (var i = 0; i < window.jigglePositions.length; i++) {
              var pos = window.jigglePositions[i];
              vertices[i * 2] = Math.min(Math.max(pos.x, 0), baseMap.width);
              vertices[i * 2 + 1] = Math.min(Math.max(pos.y, 0), baseMap.height);

              vertices2[i * 2] = vertices[i * 2];
              vertices2[i * 2 + 1] = vertices[i * 2 + 1];
            }
          }
        }
        window.jiggledBaseMapMesh.geometry.buffers[0].update();
        window.jiggledDepthMapMesh.geometry.buffers[0].update();
    
        window.jiggledDepthMapMesh.visible = true;
        app.renderer.render(jiggledDepthMapMesh, window.jiggledDepthMapRT.texture, true);
        window.jiggledDepthMapMesh.visible = false;

        window.jiggledBaseMapMesh.visible = true;
        app.renderer.render(jiggledBaseMapMesh, window.jiggledBaseMapRT.texture, true);
        window.jiggledBaseMapMesh.visible = false;
        window.displacementFilter.uniforms.baseMap = window.jiggledBaseMapRT.texture;

      }
      window.displacementFilter.uniforms.maskMap = mmFinalSprite.texture;
      window.displacementFilter.uniforms.maskMapMode = isMaskEditing ? 1 : 0;
      window.displacementFilter.uniforms.selectedMaskId = maskEditingId;


      window.displacementFilter.uniforms.jiggleMap = jmFinalSprite.texture;

      window.displacementFilter.uniforms.jiggleMapMode = isJiggleEditing ? 1 : 0;

      // draw the filter...
      filterManager.applyFilter(this, input, output);
    }

    PIXI.DepthPerspectiveOffsetFilter.apply = function (filterManager, input, output) {
      if (window.displacementFilter && window.displacementFilter.uniforms) {
        this.uniforms.frameWidth = window.displacementFilter.uniforms.frameWidth;
        this.uniforms.frameHeight = window.displacementFilter.uniforms.frameHeight;
        this.uniforms.canvasSize = [app.renderer.width, app.renderer.height];

        this.uniforms.quality = window.displacementFilter.uniforms.quality;

        this.uniforms.textureScale = window.displacementFilter.uniforms.textureScale;
        this.padding = window.displacementFilter.padding;

        this.uniforms.pan = window.displacementFilter.uniforms.pan;
        this.uniforms.scale = window.displacementFilter.uniforms.scale;
        this.uniforms.focus = window.displacementFilter.uniforms.focus;
        this.uniforms.offset = window.displacementFilter.uniforms.offset;

        this.uniforms.zoom = window.displacementFilter.uniforms.zoom;

        this.uniforms.textureWidth = window.displacementFilter.uniforms.textureWidth;
        this.uniforms.textureHeight = window.displacementFilter.uniforms.textureHeight;
        this.uniforms.textureSize = [this.uniforms.textureWidth, this.uniforms.textureHeight];
        this.uniforms.textureScale = window.displacementFilter.uniforms.textureScale;
      }
      this.uniforms.displayMode = 3;

      // draw the filter...
      filterManager.applyFilter(this, input, output);
    }




    window.displacementFilter = PIXI.DepthPerspectiveFilter;
    window.displacementFilter.uniforms.textureScale = 1.0;
    window.displacementFilter.padding = 0;

    window.displacementFilter.uniforms.pan = [0.0, 0.0];
    window.displacementFilter.uniforms.scale = 1.0;
    window.displacementFilter.uniforms.focus = 0.5;
    window.displacementFilter.uniforms.offset = [0.0, 0.0];

    window.displacementFilter.uniforms.displayMode = 2;




    // The active layer is rendered with the original displacement shader into
    // its own screen-sized texture.  The stage then runs the small composite
    // shader, which stacks every layer over the purple/grid backdrop.
    activeDummy = new PIXI.Sprite.from(PIXI.Texture.WHITE);
    activeRenderContainer = new PIXI.Container();
    activeRenderContainer.addChild(activeDummy);
    activeRenderContainer.filters = [window.displacementFilter];
    window.displacementFilter.uniforms.alphaOnly = 1;

    compositeFilter = new PIXI.Filter(null, compositeFrag, {
      bgMap: PIXI.Texture.EMPTY,
      layerCount: 0,
      layer0: PIXI.Texture.EMPTY,
      layer1: PIXI.Texture.EMPTY,
      layer2: PIXI.Texture.EMPTY,
      layer3: PIXI.Texture.EMPTY,
      layer4: PIXI.Texture.EMPTY,
      layer5: PIXI.Texture.EMPTY
    });

    container.filters = [compositeFilter];
    container.addChild(dummySprite); // let the filter to "do something"


    window.offsetFilter = PIXI.DepthPerspectiveOffsetFilter;

    let containerReverseMap = new PIXI.Container();
    containerReverseMap.filters = [window.offsetFilter];
    containerReverseMap.addChild(reverseMapSprite);



    var bmFinalSprite = new PIXI.Sprite(PIXI.RenderTexture.create(600, 800));
    bmFinalSprite.name = 'bmFinalSprite';

    let bmContainer = new PIXI.Container();
    bmContainer.name = 'bmContainer';
    bmContainer.addChild(baseMapSprite);

    let cursorContainer = new PIXI.Container();
    cursorContainer.name = 'cursorContainer';
    bmContainer.addChild(cursorContainer);

    var gridGraphics = new PIXI.Graphics();
    // The grid is drawn in screen space behind the composited layers (see
    // bgGrid / updateBackground), not into the layer's base map.


    var dmFinalSprite = new PIXI.Sprite(PIXI.RenderTexture.create(600, 800));
    dmFinalSprite.name = 'dmFinalSprite';

    let dm1Container = new PIXI.Container();
    dm1Container.name = 'dm1Container';
    dm1Container.addChild(dm1Sprite);


    let dm2Container = new PIXI.Container();
    dm2Container.name = 'dm2Container';
    dm2Container.addChild(dm2Sprite);

    
    var mmFinalSprite = new PIXI.Sprite(PIXI.RenderTexture.create(600, 800));
    mmFinalSprite.name = 'mmFinalSprite';

    let mm2Container = new PIXI.Container();
    mm2Container.name = 'mm2Container';
    mm2Container.addChild(mm2Sprite);
    
    let blueContainer = new PIXI.Container();
    blueContainer.name = 'blueContainer';
    blueContainer.addChild(blueSprite);

    var jmFinalSprite = new PIXI.Sprite(PIXI.RenderTexture.create(600, 800));
    jmFinalSprite.name = 'jmFinalSprite';


    let maskContainer = new PIXI.Container();
    maskContainer.name = 'maskContainer';
    maskContainer.addChild(maskSprite);


    let depthCacheContainer = new PIXI.Container();
    depthCacheContainer.name = 'depthCacheContainer';

    let maskCacheContainer = new PIXI.Container();
    maskCacheContainer.name = 'maskCacheContainer';

    let jiggleCacheContainer = new PIXI.Container();
    jiggleCacheContainer.name = 'jiggleCacheContainer';

    app.stage.addChild(depthCacheContainer);
    app.stage.addChild(maskCacheContainer);
    app.stage.addChild(jiggleCacheContainer);

    app.stage.addChild(maskContainer);

    app.stage.addChild(dmFinalSprite);
    app.stage.addChild(bmFinalSprite);
    app.stage.addChild(mmFinalSprite);
    app.stage.addChild(jmFinalSprite);
    app.stage.addChild(mm2Container);
    app.stage.addChild(blueContainer);
    app.stage.addChild(bmContainer);
    app.stage.addChild(dm2Container);


    app.stage.addChild(containerReverseMap);
    app.stage.addChild(container);

    // ------------------------------------------------------------------
    // Layer renderers / compositor
    //
    // Each layer is rendered by displacementFrag into a screen-sized render
    // texture with alpha preserved (alphaOnly = 1).  The composite shader
    // then stacks those textures bottom-to-top over an opaque purple/grid
    // backdrop.  The purple fill and grid therefore only show through pixels
    // that are transparent in every layer.
    // ------------------------------------------------------------------

    function createLayerRenderer(layer, index) {
      const maskColorsZero = new Array(768).fill(0);
      const filter = new PIXI.Filter(null, displacementFrag, {
        displacementMap: PIXI.Texture.from(layer.depthSrc),
        baseMap: PIXI.Texture.from(layer.colorSrc),
        jiggleMap: PIXI.Texture.EMPTY,
        maskMap: PIXI.Texture.EMPTY,
        jiggleMapMode: 0,
        maskMapMode: 0,
        selectedMaskId: 0,
        maskColors: maskColorsZero,
        alphaOnly: 1,
        displayMode: 2,
        pomMode: 0,
        pan: [0, 0],
        zoom: 1,
        offset: [0, 0],
        scale: 1,
        focus: 0.5,
        quality: 1,
        textureSize: [1, 1],
        textureWidth: 1,
        textureHeight: 1,
        textureScale: 1,
        canvasSize: [1, 1],
        frameWidth: 1,
        frameHeight: 1
      });

      filter.apply = function (filterManager, input, output) {
        const g = window.displacementFilter.uniforms;
        const tw = g.textureWidth || 1;
        const th = g.textureHeight || 1;

        this.uniforms.frameWidth = input.width;
        this.uniforms.frameHeight = input.height;
        this.uniforms.canvasSize = [app.renderer.width, app.renderer.height];

        this.uniforms.pan = g.pan;
        this.uniforms.zoom = g.zoom;
        this.uniforms.offset = g.offset;
        this.uniforms.scale = g.scale;
        this.uniforms.focus = g.focus;
        this.uniforms.quality = g.quality || 1.0;
        this.uniforms.displayMode = g.displayMode;
        this.uniforms.pomMode = g.pomMode !== undefined ? g.pomMode : 0;

        this.uniforms.alphaOnly = 1;
        this.uniforms.jiggleMapMode = 0;
        this.uniforms.maskMapMode = 0;

        this.uniforms.textureWidth = tw;
        this.uniforms.textureHeight = th;
        this.uniforms.textureSize = [tw, th];
        this.uniforms.textureScale = 1.0;

        filterManager.applyFilter(this, input, output);
      };

      const dummy = new PIXI.Sprite.from(PIXI.Texture.WHITE);
      const cont = new PIXI.Container();
      cont.addChild(dummy);
      cont.filters = [filter];

      const w = Math.max(1, app.renderer.screen.width || app.renderer.width || 1);
      const h = Math.max(1, app.renderer.screen.height || app.renderer.height || 1);
      const rt = PIXI.RenderTexture.create(w, h);

      return { layer, index, filter, container: cont, dummy, rt };
    }

    function rebuildLayerRenderers() {
      if (!compositeFilter) return;

      for (const r of layerRenderers) {
        if (r.rt) { r.rt.destroy(true); r.rt = null; }
        if (r.filter) { r.filter.destroy(); r.filter = null; }
        if (r.container) { r.container.destroy({ children: true }); r.container = null; }
      }
      layerRenderers = [];

      for (let i = 1; i < layers.length && i < MAX_COMPOSITE_LAYERS; i++) {
        layerRenderers.push(createLayerRenderer(layers[i], i));
      }

      updateCompositeUniforms();
    }

    function ensureRenderTargets() {
      if (!compositeFilter) return;

      const w = Math.max(1, app.renderer.screen.width || app.renderer.width || 1);
      const h = Math.max(1, app.renderer.screen.height || app.renderer.height || 1);

      if (!activeLayerRT || activeLayerRT.width !== w || activeLayerRT.height !== h) {
        if (activeLayerRT) activeLayerRT.destroy(true);
        activeLayerRT = PIXI.RenderTexture.create(w, h);
      }
      if (!bgRT || bgRT.width !== w || bgRT.height !== h) {
        if (bgRT) bgRT.destroy(true);
        bgRT = PIXI.RenderTexture.create(w, h);
      }
      for (const r of layerRenderers) {
        if (!r.rt || r.rt.width !== w || r.rt.height !== h) {
          if (r.rt) r.rt.destroy(true);
          r.rt = PIXI.RenderTexture.create(w, h);
        }
      }

      if (activeDummy) { activeDummy.width = w; activeDummy.height = h; }
      for (const r of layerRenderers) { r.dummy.width = w; r.dummy.height = h; }

      updateCompositeUniforms();
    }

    function updateCompositeUniforms() {
      if (!compositeFilter) return;

      let n = 0;
      // layers[0] is the topmost layer, so composite from the end (background)
      // towards the front.
      for (let i = layers.length - 1; i >= 0 && n < MAX_COMPOSITE_LAYERS; i--) {
        let rt = null;
        if (i === 0) {
          rt = activeLayerRT;
        } else {
          const r = layerRenderers.find(x => x.index === i);
          if (r) rt = r.rt;
        }
        if (!rt) continue;
        compositeFilter.uniforms['layer' + n] = rt;
        n++;
      }
      for (let i = n; i < MAX_COMPOSITE_LAYERS; i++) {
        compositeFilter.uniforms['layer' + i] = PIXI.Texture.EMPTY;
      }
      compositeFilter.uniforms.layerCount = n;
    }

    function updateBackground() {
      if (!bgRT || !bgContainer || !bgFill || !bgGrid) return;

      const w = bgRT.width;
      const h = bgRT.height;

      bgFill.clear();
      bgFill.beginFill(0x8080ff, 1);
      bgFill.drawRect(0, 0, w, h);
      bgFill.endFill();

      bgGrid.clear();
      if (bgVisible && window.displacementFilter && window.displacementFilter.uniforms) {
        const u = window.displacementFilter.uniforms;
        const tw = u.textureWidth || bmImage.width || w;
        const th = u.textureHeight || bmImage.height || h;
        const zoom = u.zoom || 1;
        const fit = Math.min(w / tw, h / th);
        const scale = fit * zoom;
        const pan = u.pan || [0, 0];
        const gw = (window.gridW || 10) * scale;
        const gh = (window.gridH || 10) * scale;
        const ox = w / 2 - pan[0] - (tw / 2) * scale;
        const oy = h / 2 - pan[1] - (th / 2) * scale;

        bgGrid.lineStyle(1, 0xffc2c2, 0.1);
        if (gw > 2) {
          const k0 = Math.ceil((0 - ox) / gw);
          for (let x = ox + k0 * gw; x <= w; x += gw) {
            bgGrid.moveTo(x, 0);
            bgGrid.lineTo(x, h);
          }
        }
        if (gh > 2) {
          const k0 = Math.ceil((0 - oy) / gh);
          for (let y = oy + k0 * gh; y <= h; y += gh) {
            bgGrid.moveTo(0, y);
            bgGrid.lineTo(w, y);
          }
        }
      }

      app.renderer.render(bgContainer, bgRT, true);
      compositeFilter.uniforms.bgMap = bgRT;
    }

    function renderLayers() {
      if (!compositeFilter || !activeRenderContainer) return;

      ensureRenderTargets();

      const w = Math.max(1, app.renderer.screen.width || app.renderer.width || 1);
      const h = Math.max(1, app.renderer.screen.height || app.renderer.height || 1);

      activeDummy.width = w;
      activeDummy.height = h;

      window.displacementFilter.uniforms.alphaOnly = 1;
      app.renderer.render(activeRenderContainer, activeLayerRT, true);

      for (const r of layerRenderers) {
        r.dummy.width = w;
        r.dummy.height = h;
        app.renderer.render(r.container, r.rt, true);
      }

      updateBackground();
      updateCompositeUniforms();
    }

    bgContainer = new PIXI.Container();
    bgFill = new PIXI.Graphics();
    bgGrid = new PIXI.Graphics();
    bgContainer.addChild(bgFill);
    bgContainer.addChild(bgGrid);

    ensureRenderTargets();
    rebuildLayerRenderers();

    // app.stage.addChild(window.jiggledDepthMapRT);
    // app.stage.addChild(window.jiggledBaseMapRT);



    let tiltX;
    let tiltY;
    let isTilting = false;

    let panX;
    let panY;
    let isPanning = false;

    let isDrawing = false;

    $('#main-canvas').bind('mousedown', function (event) {
      switch (event.button) {
        case 2:
          tiltX = app.renderer.plugins.interaction.mouse.global.x;
          tiltY = app.renderer.plugins.interaction.mouse.global.y;
          isTilting = true;
          break;
        case 1:
          panX = app.renderer.plugins.interaction.mouse.global.x;
          panY = app.renderer.plugins.interaction.mouse.global.y;
          isPanning = true;
          return false;
        case 0:
          if (modifyKey == 'shift') {
            let checkbox = document.getElementById('mask-' + document.getElementById('mask-id-span').innerText);
            if (checkbox) {
              checkbox.checked = true;
              updateMaskIndicator();
            }
          } else if (modifyKey == 'alt') {
            let checkbox = document.getElementById('mask-' + document.getElementById('mask-id-span').innerText);
            if (checkbox) {
              checkbox.checked = false;
              updateMaskIndicator();
            }
          } else {
            startDrawing();
          }
          break;
      }
    }
    );

    $('#main-canvas').bind('mouseup', function (event) {
      if (event.which == 3 & event.originalEvent.detail == 2) {
        // Double right click to reset the tilt angle
        tiltX = 0;
        tiltY = 0;
        isTilting = false;
        window.displacementFilter.uniforms.offset[0] = 0;
        window.displacementFilter.uniforms.offset[1] = 0;
        needUpdateReverseMapBuffer = true;
        return;
      }

      switch (event.button) {
        case 2:
          isTilting = false;
          resetJigglePosition();
          break;
        case 1:
          isPanning = false;
          break;
        case 0:
          if (isDrawing) {
            endDrawing();
          }
          break;
      }
    }
    );

    window.displacementFilter.uniforms.zoom = 1.0;
    $('#main-canvas').bind('mousewheel', function (e) {

      // When pressing ctrl, change brush size
      if (e.ctrlKey) {
        // Prevent Chrome to scale the page
        e.preventDefault();

        if (e.originalEvent.wheelDelta > 0 && brushSizeSliders[0].value < 200 && !isDrawing) {
          brushSizeSliders[0].value = parseInt(brushSizeSliders[0].value) * 1.1 + 1;
          brushSizeChange({target:{value:brushSizeSliders[0].value}});
        } else if (e.originalEvent.wheelDelta < 0 && brushSizeSliders[0].value > 1 && !isDrawing) {
          brushSizeSliders[0].value = (parseInt(brushSizeSliders[0].value) - 1) * 0.9;
          brushSizeChange({target:{value:brushSizeSliders[0].value}});
        }
        return;
      }

      needUpdateReverseMapBuffer = true;

      if (e.originalEvent.wheelDelta / 120 > 0) {
        if (window.displacementFilter.uniforms.zoom < 30.0) {
          window.displacementFilter.uniforms.zoom *= 1.1;

          let mx = app.renderer.plugins.interaction.mouse.global.x - app.renderer.width / 2.0;
          window.displacementFilter.uniforms.pan[0] += mx;
          window.displacementFilter.uniforms.pan[0] *= 1.1;
          window.displacementFilter.uniforms.pan[0] -= mx;

          let my = app.renderer.plugins.interaction.mouse.global.y - app.renderer.height / 2.0;
          window.displacementFilter.uniforms.pan[1] += my;
          window.displacementFilter.uniforms.pan[1] *= 1.1;
          window.displacementFilter.uniforms.pan[1] -= my;

        }
      }
      else {
        window.displacementFilter.uniforms.zoom /= 1.1;

        let mx = app.renderer.plugins.interaction.mouse.global.x - app.renderer.width / 2.0;
        window.displacementFilter.uniforms.pan[0] += mx;
        window.displacementFilter.uniforms.pan[0] /= 1.1;
        window.displacementFilter.uniforms.pan[0] -= mx;

        let my = app.renderer.plugins.interaction.mouse.global.y - app.renderer.height / 2.0;
        window.displacementFilter.uniforms.pan[1] += my;
        window.displacementFilter.uniforms.pan[1] /= 1.1;
        window.displacementFilter.uniforms.pan[1] -= my;
      }

      // When zoomed in, use nearest pixel rendering to ensure accuracy, 
      // When zoomed out, use linear mode to reduce aliasing effects
      window.jiggledBaseMapRT.texture.baseTexture.scaleMode = window.displacementFilter.uniforms.zoom >= 1.0 ? PIXI.SCALE_MODES.NEAREST : PIXI.SCALE_MODES.LINEAR;
      window.jiggledDepthMapRT.texture.baseTexture.scaleMode = window.displacementFilter.uniforms.zoom >= 1.0 ? PIXI.SCALE_MODES.NEAREST : PIXI.SCALE_MODES.LINEAR;

    }
    );

    let endx = 0;
    let endy = 0;



    function step(timestamp) {
      if (baseMapSprite && baseMapSprite.texture && app.renderer.view.style) {

        if ((isPanning || isTilting || isDrawing) && (endx != app.renderer.plugins.interaction.mouse.global.x || endy != app.renderer.plugins.interaction.mouse.global.y)) {
          needUpdateReverseMapBuffer = true;
        }
        endx = app.renderer.plugins.interaction.mouse.global.x;
        endy = app.renderer.plugins.interaction.mouse.global.y;

        if (isTilting) {
          let radius = Math.min(app.renderer.width, app.renderer.height);
          window.displacementFilter.uniforms.offset[0] -= ((endx - tiltX) / radius * 2);
          window.displacementFilter.uniforms.offset[1] += ((endy - tiltY) / radius * 2);

          let xy = Math.sqrt(window.displacementFilter.uniforms.offset[0] * window.displacementFilter.uniforms.offset[0] + window.displacementFilter.uniforms.offset[1] * window.displacementFilter.uniforms.offset[1]);
          if (xy / 0.5 > 1) {
            window.displacementFilter.uniforms.offset[0] /= xy / 0.5;
            window.displacementFilter.uniforms.offset[1] /= xy / 0.5;
          }

          tiltX = endx;
          tiltY = endy;
        }

        if (isPanning) {
          window.displacementFilter.uniforms.pan[0] -= ((endx - panX));
          window.displacementFilter.uniforms.pan[1] -= ((endy - panY));

          panX = endx;
          panY = endy;
        }

        if (window.jiggledBaseMapMesh) {
          var vertices = window.jiggledBaseMapMesh.geometry.buffers[0].data;
          // Grid is now a screen-space backdrop; the jiggle vertices are no
          // longer drawn into the base map.
        }

        handleMouseMove();

      }

      if (window.displacementFilter.uniforms && window.displacementFilter.uniforms.canvasSize && window.displacementFilter.uniforms.textureSize) {

        let r, g, b, a;

        let x = Math.round(app.renderer.plugins.interaction.mouse.global.x);
        let y = Math.round(app.renderer.plugins.interaction.mouse.global.y);
        let w = window.displacementFilter.uniforms.canvasSize[0];
        let h = window.displacementFilter.uniforms.canvasSize[1];
        let pos = (y * w + x) * 4;
        if (needUpdateReverseMapBuffer) {

          // only enable filter when updating cursor position map cache
          containerReverseMap.filters = [window.offsetFilter];

          if (isPanning || isTilting || isDrawing) {

            if (!isDrawing) {
              // Reduce cursor position accuracy if not drawing for high FPS when panning or tilting
              // Drawing still need high cursor position accuracy
              PIXI.DepthPerspectiveFilter.uniforms.quality = 0.1;
            }

            // If the user is changing the viewport, there is not useful to cache the full screen reverse map
            // We only pick one pixel for the current cursor position
            let rgba = extractOnePixel(containerReverseMap, x, y);

            // Resume cursor position accuracy
            PIXI.DepthPerspectiveFilter.uniforms.quality = 1.0;

            r = rgba[0];
            g = rgba[1];
            b = rgba[2];
            a = rgba[3];
          } else {
            // The user is moving cursor but not changing the viewport nor drawing
            // It is helpful to cache the whole screen size reverse map buffer for better performance
            needUpdateReverseMapBuffer = false;
            reverseMapBuffer = extractPixelsWithoutPostmultiply(containerReverseMap);
            r = reverseMapBuffer[pos];
            g = reverseMapBuffer[pos + 1];
            b = reverseMapBuffer[pos + 2];
            a = reverseMapBuffer[pos + 3];
          }

          // disable filter to improve performance when no need to updating cursor position cache
          containerReverseMap.filters = [];
        } else {
          // existing reverse map buffer cache is still valid
          r = reverseMapBuffer[pos];
          g = reverseMapBuffer[pos + 1];
          b = reverseMapBuffer[pos + 2];
          a = reverseMapBuffer[pos + 3];
        }


        // scale = zoom * fit
        let scale = window.displacementFilter.uniforms.zoom *
          Math.min(w / window.displacementFilter.uniforms.textureSize[0], h / window.displacementFilter.uniforms.textureSize[1]);

        let mouseX = (app.renderer.plugins.interaction.mouse.global.x - w / 2 + window.displacementFilter.uniforms.textureSize[0] / 2 * scale);
        mouseX += window.displacementFilter.uniforms.pan[0];
        mouseX = mouseX / scale;
        curOnTexX = mouseX + ((r - 128. + (b - 128.) / 256.) / 256.) * window.displacementFilter.uniforms.textureSize[0] + 0.5;

        let mouseY = (app.renderer.plugins.interaction.mouse.global.y - h / 2 + window.displacementFilter.uniforms.textureSize[1] / 2 * scale);
        mouseY += window.displacementFilter.uniforms.pan[1];
        mouseY = mouseY / scale;
        curOnTexY = mouseY + ((g - 128. + (a - 128.) / 256.) / 256.) * window.displacementFilter.uniforms.textureSize[1] + 0.5;

        // Update cursor image
        updateCursorImage();


        
        // Update cursor tooltip
        if (modifyKey != '') {
          document.getElementById('tooltip-span').style.visibility = "visible";

          let depthValue = extractOnePixel(dm2Container, curOnTexX, curOnTexY)[0];
          let maskId = extractOnePixel(mm2Container, curOnTexX, curOnTexY)[1];
          document.getElementById('depth-value-span').innerText = depthValue;
          document.getElementById('mask-id-span').innerText = maskId;
          document.getElementById('tooltip-span').style.backgroundColor = "rgba(" + (maskColor[maskId].r / 2 + 127) + "," + (maskColor[maskId].g / 2 + 127) + "," + (maskColor[maskId].b / 2 + 127) + "," + 1 + ")";
        } else {
          document.getElementById('tooltip-span').style.visibility = "hidden";
        }
      }
      app.renderer.render(bmContainer, bmFinalSprite.texture, true);
      if (window.jiggledBaseMapMesh) {
        window.jiggledBaseMapMesh.textureUpdated();
      }
      app.renderer.render(dm2Container, dmFinalSprite.texture, true);
      if (window.jiggledDepthMapMesh) {
        window.jiggledDepthMapMesh.textureUpdated();
      }
      app.renderer.render(mm2Container, mmFinalSprite.texture, true);

      app.renderer.render(blueContainer, jmFinalSprite.texture, true);
      // if (window.jiggledDepthMapMesh) {
      //   window.jiggledDepthMapMesh.textureUpdated();
      // }

      // Render every layer to its own texture, then update the composite pass.
      renderLayers();
    }
    PIXI.Ticker.shared.add(step);

    // Listen for window resize events
    window.addEventListener('resize', resize);

    function updateCursorImage() {
      if (!isNaN(curOnTexX) && !isNaN(curOnTexY)) {
        bm3Ctx.clearRect(0, 0, dmCanvas.width, dmCanvas.height);
        bm3Ctx.drawImage(bm2Canvas, 0, 0);
        bm3Texture.update();

        while (cursorContainer.children[0]) {
          cursorContainer.removeChild(cursorContainer.children[0]);
        }
        let graphics = new PIXI.Graphics();
        graphics.blendMode = PIXI.BLEND_MODES.ADD;
        graphics.alpha = 0.5;
        const circle = graphics.lineStyle({
          width: 0, alignment: 0.5
        }).beginFill((128 << 16) + (128 << 8) + 255).drawCircle(Math.round(curOnTexX) - 0.5, Math.round(curOnTexY) - 0.5, brushSizeSliders[0].value - 0.5).endFill();
        cursorContainer.addChild(circle);
      }
    }

    // Resize function window
    function resize() {
      // Resize the renderer
      const parent = app.view.parentNode;
      app.renderer.resize(parent.clientWidth, parent.clientHeight);

      reverseMapSprite.width = app.renderer.screen.width;
      reverseMapSprite.height = app.renderer.screen.height;

      dummySprite.width = app.renderer.screen.width;
      dummySprite.height = app.renderer.screen.height;

      ensureRenderTargets();
    }


    function startDrawing() {
      if (strokes.length == 0 || strokes[strokes.length - 1].path == null || strokes[strokes.length - 1].path.length > 0) {
        strokes.push({ path: [], mask: 65535, brushId: 0 });
        document.getElementById('undo-button').disabled = strokes.length == 0;
      }
      strokes[strokes.length - 1].brushId = brushId;


      // Remove everything in the redo stack
      redoList = [];
      document.getElementById('undo-button').disabled = false;
      document.getElementById('redo-button').disabled = redoList.length == 0;

      // Remove invalid cache thats only for those redo steps
      let invalidCacheSnapshots = cacheSnapshots.filter(e => e.step > strokes.length - 1); // delete this cache
      for (let k = 0; k < invalidCacheSnapshots.length; k++) {
        invalidCacheSnapshots[k].dm.destroy(true);
        invalidCacheSnapshots[k].mm.destroy(true);
        invalidCacheSnapshots[k].jm.destroy(true);
      }
      cacheSnapshots = cacheSnapshots.filter(e => e.step <= strokes.length - 1);



      if (isMaskEditing) {
        strokes[strokes.length - 1].r1 = parseInt(brushSizeSliders[0].value);
        strokes[strokes.length - 1].value = maskEditingId;
        strokes[strokes.length - 1].isMaskEditing = true;
      } else if (isJiggleEditing) {
        strokes[strokes.length - 1].r1 = parseInt(brushSizeSliders[0].value);
        strokes[strokes.length - 1].value = parseInt(document.getElementById('jiggle-value-slider').value);
        strokes[strokes.length - 1].isJiggleEditing = true;
      } else {
        switch (brushId) {
          default:
          case 0:
            strokes[strokes.length - 1].r1 = parseInt(brushSizeSliders[0].value);
            strokes[strokes.length - 1].r2 = parseInt(document.getElementById('pen-outer-radius-slider').value);
            strokes[strokes.length - 1].value = parseInt(document.getElementById('pen-value-slider').value) * penFlip;
            break;
          case 1:
            strokes[strokes.length - 1].r1 = parseInt(brushSizeSliders[0].value);
            strokes[strokes.length - 1].value = parseInt(document.getElementById('roller-value-slider').value);
            break;
          case 2:
            strokes[strokes.length - 1].r1 = parseInt(brushSizeSliders[0].value);
            strokes[strokes.length - 1].value = parseInt(document.getElementById('smooth-value-slider').value);
            break; f
        }
      }



      isDrawing = true;
    }

    function endDrawing() {
      updateCache();
      if (isDrawing) {
        resetJiggleMovementFromDepth(dm2Texture);
      }
      isDrawing = false;
      if (isMaskEditing) {
        refreshMaskListPanel();
      }
      if (isJiggleEditing) {

      
        let currentJiggleRenderTexture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
        var jiggleCacheSprite = new PIXI.Sprite(currentJiggleRenderTexture);
        jiggleCacheContainer.addChild(jiggleCacheSprite);
        app.renderer.render(blueContainer, currentJiggleRenderTexture);
  
        resetJiggleStrength(currentJiggleRenderTexture);
      }
    }

    let strokes = [];

    let cacheSnapshots = [];

    
    function updateCache() {
      let stepNum = strokes.length;

      let currentDepthRenderTexture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      var depthCacheSprite = new PIXI.Sprite(currentDepthRenderTexture);
      depthCacheSprite.name = 'stepCacheSprite-' + stepNum;
      depthCacheContainer.addChild(depthCacheSprite);

      let currentMaskRenderTexture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      var maskCacheSprite = new PIXI.Sprite(currentMaskRenderTexture);
      maskCacheSprite.name = 'maskCacheSprite-' + stepNum;
      maskCacheContainer.addChild(maskCacheSprite);


      let currentJiggleRenderTexture = PIXI.RenderTexture.create(dmImage.width, dmImage.height);
      var jiggleCacheSprite = new PIXI.Sprite(currentJiggleRenderTexture);
      jiggleCacheSprite.name = 'jiggleCacheSprite-' + stepNum;
      jiggleCacheContainer.addChild(jiggleCacheSprite);


      if (strokes.length == 0) {
        app.renderer.render(dm1Sprite, currentDepthRenderTexture);
        app.renderer.render(dm1Sprite, currentMaskRenderTexture);
        app.renderer.render(dm1Sprite, currentJiggleRenderTexture);
      } else {
        app.renderer.render(dm2Container, currentDepthRenderTexture);
        app.renderer.render(mm2Container, currentMaskRenderTexture);
        app.renderer.render(blueContainer, currentJiggleRenderTexture);
      }

      cacheSnapshots.push({ step: stepNum, dm: depthCacheSprite, mm: maskCacheSprite , jm: jiggleCacheSprite });
      let j = 0; // j is the position of the previous cached object. must older than current position
      for (let k = 1; k < cacheSnapshots.length; k++) {
        let c = cacheSnapshots[k];
        if (3 * c.step - 2 * j <= stepNum) {
          cacheSnapshots = cacheSnapshots.filter(e => e !== c); // delete this cache
          c.dm.destroy(true);
          c.mm.destroy(true);
          c.jm.destroy(true);
          break; // for each new step, it will at most delete one old cache
        } else {
          j = c.step;
        }
      }

      app.renderer.render(depthCacheSprite, dm2Texture);
      app.renderer.render(maskCacheSprite, mm2Texture);
      app.renderer.render(jiggleCacheSprite, blueTexture);

      // remove all children
      while (dm2Container.children[0]) {
        dm2Container.removeChild(dm2Container.children[0]);
      }
      dm2Container.addChild(dm2Sprite);

      while (mm2Container.children[0]) {
        mm2Container.removeChild(mm2Container.children[0]);
      }
      mm2Container.addChild(mm2Sprite);
      
      while (blueContainer.children[0]) {
        blueContainer.removeChild(blueContainer.children[0]);
      }
      blueContainer.addChild(blueSprite);
    }




    function handleMouseMove() {
      let currentPoint = { x: Math.round(curOnTexX), y: Math.round(curOnTexY) };
      let currentStroke = strokes[strokes.length - 1];
      if (isDrawing && +
        (currentStroke.path.length == 0 ||
          currentPoint.x != currentStroke.path[currentStroke.path.length - 1].x ||
          currentPoint.y != currentStroke.path[currentStroke.path.length - 1].y)) {
        // It is the first point or new point
        currentStroke.path.push(currentPoint);

        redraw()
      }
    }

    function redraw() {
      // Get the closest cached steps
      if (cacheSnapshots.length == 0) {
        updateCache();
      }
      let cached;
      for (let k = 0; k < cacheSnapshots.length; k++) {
        if (cacheSnapshots[k].step <= strokes.length) {
          cached = cacheSnapshots[k];
        }
      }
      app.renderer.render(cached.dm, dm2Texture);
      app.renderer.render(cached.mm, mm2Texture);
      app.renderer.render(cached.jm, blueTexture);

      if (strokes.length > 0) {
        strokes[strokes.length - 1].mask = getCurrentMaskSelected();
      }


      // remove all children
      while (dm2Container.children[0]) {
        dm2Container.removeChild(dm2Container.children[0]);
      }
      dm2Container.addChild(dm2Sprite);
      while (mm2Container.children[0]) {
        mm2Container.removeChild(mm2Container.children[0]);
      }
      mm2Container.addChild(mm2Sprite);
      while (blueContainer.children[0]) {
        blueContainer.removeChild(blueContainer.children[0]);
      }
      blueContainer.addChild(blueSprite);


      // Draw all uncached steps
      let maskUpdated = false;
      for (let i = cached.step; i < strokes.length; i++) {
        if (strokes[i].isMaskEditing) {
          drawMaskLine2(strokes[i], strokes[i].path, strokes[i].r1, strokes[i].value)
          maskUpdated = true;
        } else if (strokes[i].isJiggleEditing) {
          drawJiggleine2(strokes[i], strokes[i].path, strokes[i].r1, strokes[i].value);
        } else {
          switch (strokes[i].brushId) {
            default:
            case 0:
              drawSmoothLine(strokes[i], strokes[i].path, strokes[i].r1, strokes[i].r2, strokes[i].value, false);
              break;
            case 1:
              drawSmoothLine(strokes[i], strokes[i].path, strokes[i].r1, 0, strokes[i].value, true);
              break;
            case 2:
              drawSmoothLine(strokes[i], strokes[i].path, strokes[i].r1, 0, strokes[i].value, false, 1, true);
              break;
          }
        }
      }

      if (maskUpdated) {
        updateMaskIndicator();
      }
    }


    function drawSmoothLine(stroke, path, innerRadius, outerRadius, value, isAbsolute, sign = 1, isBlur = false) {
      let depth;
      if (!isAbsolute) {
        if (value < 0) {
          // Darken delta brush = invert then lighter brush then invert
          drawSmoothLine(stroke, path, innerRadius, outerRadius, -value, isAbsolute, -1, isBlur)
          return;
        } else {
          depth = value;
        }
      } else {
        depth = value;
        sign = 0;
      }


      if (stroke.lines) {
        for (let index = 0; index < stroke.lines.length; ++index) {
          stroke.lines[index].destroy(true);
        }
        stroke.lineContainer.destroy(true);
      }
      stroke.lineContainer = new PIXI.Container();
      stroke.lineContainer.name = 'line';
      stroke.lines = [];


      let alphaSum = 0; // 0.1
      for (let i = innerRadius + outerRadius + 1; i > innerRadius + 1; i--) {

        let targetAlpha = (outerRadius - i + innerRadius + 1) * 1. / outerRadius * dmCtx.globalAlpha; // 0.2
        let alphaNeeded = (targetAlpha - alphaSum) / (1 - alphaSum) / dmCtx.globalAlpha;
        // Drawing threshold
        // if the alpha is too low, the canvas will not be able to result any change
        if (alphaNeeded * dmCtx.globalAlpha >= 1. / 256 * 2) {
          drawFlatLine(stroke, path, i, depth, alphaNeeded, sign, isBlur);
          alphaSum = targetAlpha;
        }
      }

      // Draw the solid center part
      if (innerRadius + outerRadius != 0) {
        let alphaNeeded = (dmCtx.globalAlpha - alphaSum) / (1 - alphaSum) / dmCtx.globalAlpha;
        drawFlatLine(stroke, path, innerRadius, depth, alphaNeeded, sign, isBlur);
      }

      dm2Container.addChild(stroke.lineContainer);
    }

    function getCurrentMaskSelected() {
      let newMasks = { length: 0 };
      for (let i = 0; i < 255; i++) {
        let checkbox = document.getElementById('mask-' + i);
        if (!checkbox || checkbox.checked) {
          newMasks[i] = 1;
          newMasks.length = newMasks.length + 1;
        }
      }
      return newMasks;
    }

    function drawFlatLine(stroke, path, radius, depth, alpha, sign, isBlur) {
      const graphics = new PIXI.Graphics();

      let brushFilter;
      if (isBlur) {
        brushFilter = new BlurFilter();
        brushFilter.maskMap = mm2Sprite.texture;
        brushFilter.depthMap = dm2Texture;

        brushFilter.alpha = 1; // roller mode
        graphics.filters = [brushFilter];

      } else {
        brushFilter = new BrushFilter();
        brushFilter.maskMap = mm2Texture;
        if (sign > 0) {
          brushFilter.alpha = alpha;
          brushFilter.blendMode = PIXI.BLEND_MODES.ADD;
        } else if (sign < 0) {
          brushFilter.alpha = alpha;
          brushFilter.blendMode = PIXI.BLEND_MODES.SUBTRACT;
        } else {
          brushFilter.alpha = 1; // roller mode
        }
        graphics.filters = [brushFilter];
      }

      if (path.length == 1) {
        // Single point only, cannot use path
        const circle = graphics.lineStyle({
          width: 0, alignment: 0.5
        }).beginFill(depth << 16 + 0 + 0).drawCircle(path[0].x - 0.5, path[0].y - 0.5, radius - 0.5).endFill();
        circle.name = 'circle a:' + alpha + ' r:' + radius;
      } else {
        // Multi points line
        const pixiLine = graphics.lineStyle({
          width: radius * 2. - 1.,
          color: depth << 16 + 0 + 0,
          alignment: 0.5,
          join: 'round',
          cap: 'round'
        }).moveTo(path[0].x - 0.5, path[0].y - 0.5);
        pixiLine.name = 'flatLine a:' + alpha + ' r:' + radius;

        let point3;
        let point2;
        let point1;
        for (let index = 0; index < path.length; ++index) {
          let point = path[index];
          if ((point3 && point.x == point3.x && point.y == point3.y)
           || (point2 && point.x == point2.x && point.y == point2.y)
           || (point1 && point.x == point1.x && point.y == point1.y)) {
            // pixi has bug when drawing line when position n is same as n+2
            // https://github.com/pixijs/pixijs/issues/5006
            // skip this position
          } else {
            pixiLine.lineTo(point.x - 0.5, point.y - 0.5);
            point3 = point2;
            point2 = point1;
            point1 = point;
          }
        }
      }


      stroke.lines.push(graphics);
      stroke.lineContainer.addChild(graphics);

      let bounds = stroke.lineContainer.getBounds();
      graphics.filterArea = bounds.clone();
      graphics.filterArea.x = Math.max(graphics.filterArea.x, 0.0);
      graphics.filterArea.y = Math.max(graphics.filterArea.y, 0.0);
      graphics.filterArea.width = Math.min(graphics.filterArea.width + bounds.x - graphics.filterArea.x, bmImage.width - graphics.filterArea.x);
      graphics.filterArea.height = Math.min(graphics.filterArea.height + bounds.y - graphics.filterArea.y, bmImage.height - graphics.filterArea.y);
      brushFilter.brushPos = { 0: graphics.filterArea.x, 1: graphics.filterArea.y };
      brushFilter.brushSize = { 0: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.width))), 1: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.height))) };
      brushFilter.canvasSize = { 0: bmImage.width, 1: bmImage.height };
      brushFilter.maskIds = Array(256).fill(0);
      for (let i = 0; i < 256; i++) {
        brushFilter.maskIds[i] = stroke.mask[i];
      }
    }


    // Function to perform app.renderer.extract.pixels in V5 without Postmultiply alpha channel 
    function extractPixelsWithoutPostmultiply(target) {
      let BYTES_PER_PIXEL = 4;
      const renderer = app.renderer;
      let resolution;
      let frame;
      let renderTexture;
      let generated = false;

      if (target) {
        if (target instanceof PIXI.RenderTexture) {
          renderTexture = target;
        }
        else {
          renderTexture = renderer.generateTexture(target);
          generated = true;
        }
      }

      if (renderTexture) {
        resolution = renderTexture.baseTexture.resolution;
        frame = renderTexture.frame;

        // bind the buffer
        renderer.renderTexture.bind(renderTexture);
      }
      else {
        resolution = renderer.resolution;

        frame = TEMP_RECT;
        frame.width = renderer.width;
        frame.height = renderer.height;

        renderer.renderTexture.bind(null);
      }

      const width = frame.width * resolution;
      const height = frame.height * resolution;

      const webglPixels = new Uint8Array(BYTES_PER_PIXEL * width * height);

      // read pixels to the array
      const gl = renderer.gl;

      gl.readPixels(
        frame.x * resolution,
        frame.y * resolution,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        webglPixels
      );

      if (generated) {
        renderTexture.destroy(true);
      }

      return webglPixels;
    }

    // Function to extract only one pixel at specific location
    function extractOnePixel(target, x, y) {
      let BYTES_PER_PIXEL = 4;
      const renderer = app.renderer;
      let resolution;
      let frame;
      let renderTexture;
      let generated = false;

      if (target) {
        if (target instanceof PIXI.RenderTexture) {
          renderTexture = target;
        }
        else {
          renderTexture = renderer.generateTexture(target);
          generated = true;
        }
      }

      if (renderTexture) {
        resolution = renderTexture.baseTexture.resolution;
        frame = renderTexture.frame;

        // bind the buffer
        renderer.renderTexture.bind(renderTexture);
      }
      else {
        resolution = renderer.resolution;

        frame = TEMP_RECT;
        frame.width = renderer.width;
        frame.height = renderer.height;

        renderer.renderTexture.bind(null);
      }

      const width = frame.width * resolution;
      const height = frame.height * resolution;

      const webglPixels = new Uint8Array(BYTES_PER_PIXEL * 1 * 1);

      // read pixels to the array
      const gl = renderer.gl;

      gl.readPixels(
        (frame.x + x) * resolution,
        (frame.y + y) * resolution,
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        webglPixels
      );

      if (generated) {
        renderTexture.destroy(true);
      }

      return webglPixels;
    }


    const maskColor = {};
    for (let i = 0; i < 256; i++) {
      let color = {};
      color.r = 0b10000000 - ((i & 0b01000000) << 1) + ((i & 0b00000001) << 6) + 0b00100000 - ((i & 0b00001000) << 2); // r
      color.g = 0b10000000 - ((i & 0b00000010) << 6) + ((i & 0b10000000) >> 1) + 0b00100000 - ((i & 0b00010000) << 1); // g
      color.b = 0b10000000 - ((i & 0b00000100) << 5) + ((i & 0b00100000) << 1) + 0b00100000; // b
      maskColor[i] = color;
    }

    function initMaskListPanel() {
      let maskList = document.getElementById('mask-list');
      maskList.replaceChildren();


      for (let maskId = 0; maskId < 256; maskId++) {
        let li = document.createElement('li');
        li.id = 'mask-item-' + maskId;
        li.style.backgroundColor = "rgba(" + maskColor[maskId].r + "," + maskColor[maskId].g + "," + maskColor[maskId].b + "," + 0.5 + ")";

        // Create checkbox
        let input = document.createElement("input");
        input.type = 'checkbox';
        input.classList.add("uk-checkbox");
        input.id = 'mask-' + maskId;
        input.name = 'mask-checkbox';
        input.checked = true;
        input.addEventListener('change', updateMaskIndicator);

        // Create thumbnail
        let liCanvas = document.createElement("CANVAS");
        liCanvas.width = 100;
        liCanvas.height = 100;
        liCanvas.id = 'mask-thumbnail-canvas-' + maskId;


        // Create edit button
        let a = document.createElement("a");
        a.id = 'mask-edit-button-' + maskId;
        a.innerHTML = '<i class="material-icons icon-align">edit</i>';
        a.classList.add("uk-link-heading");
        a.classList.add("uk-padding-small");
        a.name = "mask-edit-icon";
        a.href = "#";
        a.setAttribute('uk-tooltip', "Edit");
        a.setAttribute('mask-id', maskId);
        a.addEventListener('click', function (e) {
          let editButtons = document.getElementsByName('mask-edit-icon');
          for (let button of editButtons) {
            button.innerHTML = '<i class="material-icons icon-align">edit</i>';
            button.setAttribute('uk-tooltip', "Edit");
          }
          if (this.getAttribute('mask-id') != maskEditingId || !isMaskEditing) {
            this.innerHTML = '<i class="material-icons icon-align">done_outline</i>';
            this.setAttribute('uk-tooltip', "Done");
            maskEditingIdLast = maskEditingId;
            maskEditingId = maskId;
            isMaskEditing = true;
          } else if (isMaskEditing) {
            isMaskEditing = false;
          }
          updateMaskIndicator();
        });

        // The # number for easier identifying
        let dd = document.createElement("div")
        dd.innerText = '#' + maskId;
        dd.style.float = 'right';
        dd.style.position = 'absolute';
        dd.style.height = 'auto';
        dd.style.bottom = '0';
        dd.style.right = '0';
        dd.style.color = 'white';
        dd.style['font-size'] = '3em';
        dd.style['font-weight'] = '100';
        dd.style.display = 'inline-block';
        dd.style['line-height'] = '1';

        let label = document.createElement("label");
        label.appendChild(a);
        label.appendChild(input);
        label.appendChild(liCanvas);

        li.appendChild(label);
        li.style.position = 'relative';
        li.appendChild(dd);

        maskList.appendChild(li);
        maskList.appendChild(li);

      }
    }
    initMaskListPanel();

    function refreshMaskListPanel(refrashAll) {
      if (!bmImage.width || !dmCtx) {
        return;
      }

      let dmTempCanvas = app.renderer.extract.canvas(mm2Container);
      let dmImageData = dmTempCanvas.getContext('2d').getImageData(0, 0, bmImage.width, bmImage.height);
      let dmdd = dmImageData.data;

      let set1 = new Map();
      for (let j = 0; j < dmdd.length; j += 4) {
        let maskId = dmdd[j + 1];
        set1.set(maskId, maskId);
      }

      for (let maskId = 0; maskId < 256; maskId++) {
        let li = document.getElementById('mask-item-' + maskId);
        li.classList.remove('mask-non-empty');
      }


      let tempCanvas = new OffscreenCanvas(bmImage.width, bmImage.height);
      const tmCtx = tempCanvas.getContext('2d');
      for (let maskId = 0; maskId < 256; maskId++) {
        if ((set1.get(maskId) === maskId) || refrashAll) {
          let li = document.getElementById('mask-item-' + maskId);

          if (set1.get(maskId) === maskId) {
            li.classList.add('mask-non-empty');
          }

          // Update thumbnail
          // Draw the temp canvas
          tmCtx.globalCompositeOperation = 'source-over';
          tmCtx.clearRect(0, 0, bmImage.width, bmImage.height);
          let tmImageData = tmCtx.createImageData(bmImage.width, bmImage.height);
          let tmdd = tmImageData.data;
          for (let j = 3; j < dmdd.length; j += 4) {
            tmdd[j] = dmdd[j - 2] == maskId ? 255 : 0; // a, if it match any given mask, opacity set to 1
          }
          tmCtx.putImageData(tmImageData, 0, 0);
          tmCtx.globalCompositeOperation = 'source-in';
          tmCtx.drawImage(bmImage, 0, 0);
          let liCanvas = document.getElementById('mask-thumbnail-canvas-' + maskId);
          let ctx = liCanvas.getContext('2d');
          ctx.clearRect(0, 0, 100, 100);
          ctx.drawImage(tempCanvas, 0, 0, 100, 100);
        }
      }
    }

    let isMaskEditing = false;
    let maskEditingId = 0;
    let maskEditingIdLast = 0;
    let isMaskIndicatorOn = true;

    let isJiggleEditing = false;
    


    function updateMaskIndicator() {
      // Redraw the basemap
      bm2Ctx = bm2Canvas.getContext('2d');
      bm2Ctx.clearRect(0, 0, bmImage.width, bmImage.height);
      bm2Ctx.drawImage(bmImage, 0, 0);

      if (!isMaskEditing && isMaskIndicatorOn) {

        let mask = getCurrentMaskSelected();

        let dmTempCanvas = app.renderer.extract.canvas(mm2Container);
        let dmImageData = dmTempCanvas.getContext('2d').getImageData(0, 0, bmImage.width, bmImage.height);
        let dmdd = dmImageData.data;

        let tempCanvas = new OffscreenCanvas(bmImage.width, bmImage.height);
        let tmCtx = tempCanvas.getContext('2d');
        let tmImageData = tmCtx.createImageData(bmImage.width, bmImage.height);
        tmImageData.data = extractPixelsWithoutPostmultiply(mm2Container);
        let tmdd = tmImageData.data;

        tmCtx.clearRect(0, 0, bmImage.width, bmImage.height);
        for (let i = 0; i < dmdd.length; i += 4) {
          // half transparent red on the masked area. invisible on the editable area
          if (mask[dmdd[i + 1]] != 1) {
            // Red
            tmdd[i] = 255;
            tmdd[i + 1] = 0;
            tmdd[i + 2] = 0;
            tmdd[i + 3] = 128;
          }
        }
        tmCtx.putImageData(new ImageData(tmdd, bmImage.width, bmImage.height), 0, 0);
        bm2Ctx.drawImage(tempCanvas, 0, 0);
      }
      bm3Texture.update();
    }

    function drawMaskLine2(stroke, path, radius, depth, maskid) {
      if (stroke.lines) {
        for (let index = 0; index < stroke.lines.length; ++index) {
          stroke.lines[index].destroy(true);
        }
        stroke.lineContainer.destroy(true);
      }
      stroke.lineContainer = new PIXI.Container();
      stroke.lineContainer.name = 'line(mask)';
      stroke.lines = [];



      const graphics = new PIXI.Graphics();

      let brushFilter;
      brushFilter = new BrushFilter();
      brushFilter.maskMap = mm2Texture;
      brushFilter.alpha = 1; // roller mode
      graphics.filters = [brushFilter];

      if (path.length == 1) {
        // Single point only, cannot use path
        const circle = graphics.lineStyle({
          width: 0, alignment: 0.5
        }).beginFill(depth << 8 + 0).drawCircle(path[0].x - 0.5, path[0].y - 0.5, radius - 0.5).endFill();
        circle.name = 'circle a:' + 1 + ' r:' + radius;
      } else {
        // Multi points line
        const pixiLine = graphics.lineStyle({
          width: radius * 2. - 1.,
          color: depth << 8 + 0 + 0,
          alignment: 0.5,
          join: 'round',
          cap: 'round'
        }).moveTo(path[0].x - 0.5, path[0].y - 0.5);
        pixiLine.name = 'flatLine a:' + 1 + ' r:' + radius;

        
        let point3;
        let point2;
        let point1;
        for (let index = 0; index < path.length; ++index) {
          let point = path[index];
          if ((point3 && point.x == point3.x && point.y == point3.y)
           || (point2 && point.x == point2.x && point.y == point2.y)
           || (point1 && point.x == point1.x && point.y == point1.y)) {
            // pixi has bug when drawing line when position n is same as n+2
            // https://github.com/pixijs/pixijs/issues/5006
            // skip this position
          } else {
            pixiLine.lineTo(point.x - 0.5, point.y - 0.5);
            point3 = point2;
            point2 = point1;
            point1 = point;
          }
        }
      }


      stroke.lines.push(graphics);
      stroke.lineContainer.addChild(graphics);

      let bounds = stroke.lineContainer.getBounds();
      graphics.filterArea = bounds.clone();
      graphics.filterArea.x = Math.max(graphics.filterArea.x, 0.0);
      graphics.filterArea.y = Math.max(graphics.filterArea.y, 0.0);
      graphics.filterArea.width = Math.min(graphics.filterArea.width + bounds.x - graphics.filterArea.x, bmImage.width - graphics.filterArea.x);
      graphics.filterArea.height = Math.min(graphics.filterArea.height + bounds.y - graphics.filterArea.y, bmImage.height - graphics.filterArea.y);
      brushFilter.brushPos = { 0: graphics.filterArea.x, 1: graphics.filterArea.y };
      brushFilter.brushSize = { 0: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.width))), 1: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.height))) };
      brushFilter.canvasSize = { 0: bmImage.width, 1: bmImage.height };
      brushFilter.maskIds = Array(256).fill(0);
      for (let i = 0; i < 256; i++) {
        brushFilter.maskIds[i] = stroke.mask[i];
      }

      mm2Container.addChild(stroke.lineContainer);
    }
    

    function drawJiggleine2(stroke, path, radius, depth) {
      if (stroke.lines) {
        for (let index = 0; index < stroke.lines.length; ++index) {
          stroke.lines[index].destroy(true);
        }
        stroke.lineContainer.destroy(true);
      }
      stroke.lineContainer = new PIXI.Container();
      stroke.lineContainer.name = 'line(jiggle)';
      stroke.lines = [];



      const graphics = new PIXI.Graphics();

      let brushFilter;
      brushFilter = new BrushFilter();
      brushFilter.maskMap = mm2Sprite.texture;
      brushFilter.alpha = 1; // roller mode
      graphics.filters = [brushFilter];

      if (path.length == 1) {
        // Single point only, cannot use path
        const circle = graphics.lineStyle({
          width: 0, alignment: 0.5
        }).beginFill(depth << 8 + 0).drawCircle(path[0].x - 0.5, path[0].y - 0.5, radius - 0.5).endFill();
        circle.name = 'circle a:' + 1 + ' r:' + radius;
      } else {
        // Multi points line
        const pixiLine = graphics.lineStyle({
          width: radius * 2. - 1.,
          color: depth << 0, // Red channel 8bit to RGB 32bit: no bitwise change
          alignment: 0.5,
          join: 'round',
          cap: 'round'
        }).moveTo(path[0].x - 0.5, path[0].y - 0.5);
        pixiLine.name = 'flatLine a:' + 1 + ' r:' + radius;

        
        let point3;
        let point2;
        let point1;
        for (let index = 0; index < path.length; ++index) {
          let point = path[index];
          if ((point3 && point.x == point3.x && point.y == point3.y)
           || (point2 && point.x == point2.x && point.y == point2.y)
           || (point1 && point.x == point1.x && point.y == point1.y)) {
            // pixi has bug when drawing line when position n is same as n+2
            // https://github.com/pixijs/pixijs/issues/5006
            // skip this position
          } else {
            pixiLine.lineTo(point.x - 0.5, point.y - 0.5);
            point3 = point2;
            point2 = point1;
            point1 = point;
          }
        }
      }


      stroke.lines.push(graphics);
      stroke.lineContainer.addChild(graphics);

      let bounds = stroke.lineContainer.getBounds();
      graphics.filterArea = bounds.clone();
      graphics.filterArea.x = Math.max(graphics.filterArea.x, 0.0);
      graphics.filterArea.y = Math.max(graphics.filterArea.y, 0.0);
      graphics.filterArea.width = Math.min(graphics.filterArea.width + bounds.x - graphics.filterArea.x, bmImage.width - graphics.filterArea.x);
      graphics.filterArea.height = Math.min(graphics.filterArea.height + bounds.y - graphics.filterArea.y, bmImage.height - graphics.filterArea.y);
      brushFilter.brushPos = { 0: graphics.filterArea.x, 1: graphics.filterArea.y };
      brushFilter.brushSize = { 0: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.width))), 1: Math.pow(2, Math.ceil(Math.log2(graphics.filterArea.height))) };
      brushFilter.canvasSize = { 0: bmImage.width, 1: bmImage.height };
      brushFilter.maskIds = Array(256).fill(1); // Jiggle map don't care about mask

      blueContainer.addChild(stroke.lineContainer);
    }

    function createDownloadCanvas() {
      let tempCanvas = document.createElement('canvas');
      tempCanvas.width = dmCanvas.width;
      tempCanvas.height = dmCanvas.height;
      let tmCtx = tempCanvas.getContext('2d');
      let tmImageData = tmCtx.createImageData(dmCanvas.width, dmCanvas.height);
      let tmdd = tmImageData.data;


      let dmData = extractPixelsWithoutPostmultiply(dm2Container);
      let mmDate = extractPixelsWithoutPostmultiply(mm2Container);
      let jmDate = extractPixelsWithoutPostmultiply(blueContainer);

      for (var i = 0; i < tmdd.length; i += 4) {
        tmdd[i + 0] = dmData[i + 0]; // the depth data
        tmdd[i + 1] = mmDate[i + 1]; // the mask ID data
        tmdd[i + 2] = jmDate[i + 2]; // reserved only. currently not used.
        tmdd[i + 3] = 255; // reserved only. currently always full
      }
      tmCtx.putImageData(tmImageData, 0, 0);
      return tempCanvas;
    }


    document.getElementById('mask-select-all').onclick = function () {
      let checkboxes = document.getElementsByName('mask-checkbox');
      for (let checkbox of checkboxes) {
        checkbox.checked = true;
      }
      updateMaskIndicator();
    }

    document.getElementById('mask-select-none').onclick = function () {
      let checkboxes = document.getElementsByName('mask-checkbox');
      for (let checkbox of checkboxes) {
        checkbox.checked = false;
      }
      updateMaskIndicator();
    }

    document.getElementById('mask-select-filter').onclick = function () {
      document.getElementById('mask-select-unfilter').hidden = false;
      this.hidden = true;
    }

    document.getElementById('mask-select-unfilter').onclick = function () {
      document.getElementById('mask-select-filter').hidden = false;
      this.hidden = true;
    }

    // UI event for download button
    let downloadButton = document.getElementById('file-download-button');
    downloadButton.addEventListener('click', function (e) {
      let link = document.createElement('a');
      link.download = 'download.png';
      link.href = createDownloadCanvas().toDataURL('image/png');
      link.click();
      link.delete;
    });

    
    document.getElementById('top-switcher').addEventListener("show", function (e) {
      let old = isJiggleEditing;
      isJiggleEditing = e.detail[0].index() == 3;

      // TODO: add this logic to auto finish mask editing when switch tab
      // isMaskEditing = isMaskEditing && e.detail[0].index() == 2;
      // updateMaskIndicator();
    });


    let brushId = 0;
    document.getElementById('brush-switcher').addEventListener("show", function (e) {
      brushId = e.detail[0].index();
    });

    let penFlip = 1;
    document.getElementById('pen-flip-switcher').addEventListener("show", function (e) {
      penFlip = 1 - e.detail[0].index() * 2; // 1 or -1
    });


    let redoList = []
    document.getElementById('undo-button').addEventListener("click", function (e) {
      redoList.push(strokes.pop());
      redraw();
      document.getElementById('undo-button').disabled = strokes.length == 0;
      document.getElementById('redo-button').disabled = false;
    });

    document.getElementById('redo-button').addEventListener("click", function (e) {
      strokes.push(redoList.pop());
      redraw()
      document.getElementById('undo-button').disabled = false;
      document.getElementById('redo-button').disabled = redoList.length == 0;
    });

    // Sync the brush size slider across all brushes
    var brushSizeSliders = document.getElementsByClassName("brush-inner-radius-slider");
    var brushSizeLabels = document.getElementsByClassName("brush-inner-radius-slider-val");
    var brushSizeChange = function (e) {
      for (var i = 0; i < brushSizeSliders.length; i++) {
        brushSizeSliders[i].value = e.target.value;
        brushSizeLabels[i].innerHTML = e.target.value;
      }
    };
    for (var i = 0; i < brushSizeSliders.length; i++) {
      brushSizeSliders[i].addEventListener('input', brushSizeChange, false);
    }



    // Drop is handled by delegation on #layer-list (see the layer list code).
    function allowDrop(event) {
      event.preventDefault();
    }







    function onKeyDown(key) {

      if (key.key === '\\') {
        // Toggle the mask indicator, just like in Photoshop
        isMaskIndicatorOn = !isMaskIndicatorOn;
        updateMaskIndicator();
      } else if (key.key === '1') {
        window.displacementFilter.uniforms.displayMode = 0;
      } else if (key.key === '2') {
        window.displacementFilter.uniforms.displayMode = 1;
      } else if (key.key === '3') {
        window.displacementFilter.uniforms.displayMode = 2;
      } else if (key.key === '4') {
        bgVisible = !bgVisible;
      } else if (key.key === 'q') {
        UIkit.switcher("#top-tab").show(0);
      } else if (key.key === 'w') {
        UIkit.switcher("#top-tab").show(1);
      } else if (key.key === 'e') {
        UIkit.switcher("#top-tab").show(2);
      } else if (key.key === 'r') {
        UIkit.switcher("#top-tab").show(3);
      } else if (key.key === 't') {
        UIkit.switcher("#top-tab").show(4);
      } else if (key.key === 'y') {
        UIkit.switcher("#top-tab").show(5);
      } else if (key.key === 'a') {
        UIkit.switcher("#top-tab").show(1);
        UIkit.switcher("#brush-tab").show(0);
        UIkit.switcher("#brush-switcher").show(0);
      } else if (key.key === 's') {
        UIkit.switcher("#top-tab").show(1);
        UIkit.switcher("#brush-tab").show(1);
        UIkit.switcher("#brush-switcher").show(1);
      } else if (key.key === 'd') {
        UIkit.switcher("#top-tab").show(1);
        UIkit.switcher("#brush-tab").show(2);
        UIkit.switcher("#brush-switcher").show(2);

      } else if (key.key === 'z') {
        UIkit.switcher("#top-tab").show(1);
        UIkit.switcher("#brush-tab").show(0);
        UIkit.switcher("#brush-switcher").show(0);
        UIkit.switcher("#flip-switcher").show(0);
        UIkit.switcher("#pen-flip-switcher").show(0);
      } else if (key.key === 'x') {
        UIkit.switcher("#top-tab").show(1);
        UIkit.switcher("#brush-tab").show(0);
        UIkit.switcher("#brush-switcher").show(0);
        UIkit.switcher("#flip-switcher").show(1);
        UIkit.switcher("#pen-flip-switcher").show(1);
      } else if (key.key === 'c') {
        // if editing mask, switch to last selected mask
        if (isMaskEditing && maskEditingIdLast != maskEditingId) {
          document.getElementById('mask-edit-button-' + maskEditingIdLast).click();
        }
      } else if (key.key === 'p') {
        // Cycle POM refinement: 0=default (3.0x), 1=legacy 1.5x, 2=clean (secant)
        const modes = [0, 1, 2];
        const u = window.displacementFilter.uniforms;
        const idx = modes.indexOf(u.pomMode);
        u.pomMode = modes[(idx + 1) % modes.length];
        updatePOMIndicator();
      } else if (key.key === ',' && strokes.length != 0 && !isDrawing) {
        redoList.push(strokes.pop());
        redraw();
        document.getElementById('undo-button').disabled = strokes.length == 0;
        document.getElementById('redo-button').disabled = false;
      } else if (key.key === '.' && redoList.length != 0 && !isDrawing) {
        strokes.push(redoList.pop());
        redraw()
        document.getElementById('undo-button').disabled = false;
        document.getElementById('redo-button').disabled = redoList.length == 0;
      }


      if (key.altKey) {
        key.preventDefault();
        modifyKey = 'alt';
      } else if (key.shiftKey) {
        key.preventDefault();
        modifyKey = 'shift';
      } else {
        modifyKey = '';
      }
    }
    document.addEventListener('keydown', onKeyDown);

    
    function onKeyUp(key) {
      modifyKey = '';
    }
    document.addEventListener('keyup', onKeyUp);

    
    let modifyKey = '';

    var tooltipSpan = document.getElementById('tooltip-span');
    var pomIndicator = document.getElementById('pom-indicator');

    function updatePOMIndicator() {
      const u = window.displacementFilter.uniforms;
      const modeNames = {
        0: 'default (3.0x)',
        1: 'legacy 1.5x',
        2: 'clean'
      };
      pomIndicator.innerText =
        'POM: ' + u.pomMode + ' (' + (modeNames[u.pomMode] || '?') + ')';
      pomIndicator.style.visibility = 'visible';
      // Auto-hide after 2 seconds
      if (updatePOMIndicator._timer) clearTimeout(updatePOMIndicator._timer);
      updatePOMIndicator._timer = setTimeout(() => {
        pomIndicator.style.visibility = 'hidden';
      }, 2000);
    }
    window.updatePOMIndicator = updatePOMIndicator;

    window.onmousemove = function (e) {
      let x = e.clientX;
      let y = e.clientY;
      tooltipSpan.style.top = (y + 40) + 'px';
      tooltipSpan.style.left = (x + 40) + 'px';
      pomIndicator.style.top = (y + 40) + 'px';
      pomIndicator.style.left = (x + 40) + 'px';


      if (e.altKey) {
        e.preventDefault();
        modifyKey = 'alt';
      } else if (e.shiftKey) {
        e.preventDefault();
        modifyKey = 'shift';
      } else {
        modifyKey = '';
      }
    };



    //// Jiggle related
    function prepareJiggle(baseMapTexture, DepthMapTexture, JiggleMapTexture) {

      window.jigglePositions = [];
      window.jiggleVelocities = [];
      window.jiggleForces = [];

      window.jiggleStaticFlags = [];
      window.jiggleMovement = [];

      window.damping = [];
      window.springiness = [];
      
     
      // the jiggle map is loaded from image resource, we can directly get the img data using a virtual canvas
      var depthImg = JiggleMapTexture.baseTexture.resource.source;
      var tempCanvas = document.createElement('canvas');
      tempCanvas.width = depthImg.width;
      tempCanvas.height = depthImg.height;
      let tmCtx = tempCanvas.getContext('2d');
      tmCtx.drawImage(depthImg, 0, 0);
      let jmData = tmCtx.getImageData(0, 0, depthImg.width, depthImg.height).data;


      // the jiggle map is loaded from image resource, we can directly get the img data using a virtual canvas
      var depthImg = DepthMapTexture.baseTexture.resource.source;
      var tempCanvas = document.createElement('canvas');
      tempCanvas.width = depthImg.width;
      tempCanvas.height = depthImg.height;
      tmCtx = tempCanvas.getContext('2d');
      tmCtx.drawImage(depthImg, 0, 0);
      let dmData = tmCtx.getImageData(0, 0, depthImg.width, depthImg.height).data;


      window.jiggleMeshW = Math.ceil(baseMapTexture.width / 10.0);
      window.jiggleMeshH = Math.ceil(baseMapTexture.height / 10.0);

      // This is the jiggled mseh
      window.jiggledDepthMapMesh = new PIXI.SimplePlane(dmFinalSprite.texture, window.jiggleMeshW, window.jiggleMeshH);

      // This is the render texture of the jiggled mseh
      window.jiggledDepthMapRT = new PIXI.Sprite(PIXI.RenderTexture.create(baseMapTexture.width, baseMapTexture.height));
      window.jiggledDepthMapRT.visible = false;
      window.jiggledBaseMapRT = new PIXI.Sprite(PIXI.RenderTexture.create(baseMapTexture.width, baseMapTexture.height));
      window.jiggledBaseMapRT.visible = false;

      
      window.jiggledBaseMapMesh = new PIXI.SimplePlane(bmFinalSprite.texture, window.jiggleMeshW, window.jiggleMeshH);
      
      app.stage.addChild(window.jiggledDepthMapRT);
      app.stage.addChild(window.jiggledDepthMapMesh);
      app.stage.addChild(window.jiggledBaseMapMesh);
      app.stage.addChild(window.jiggledBaseMapRT);
      
      window.gridW = baseMapTexture.width / (window.jiggleMeshW - 1.0);
      window.gridH = baseMapTexture.height / (window.jiggleMeshH - 1.0);
      for (var y = 0; y < window.jiggleMeshH; y++) {
        for (var x = 0; x < window.jiggleMeshW; x++) {
          window.jigglePositions.push({ x: window.gridW * x, y: y * window.gridH });
          window.jiggleVelocities.push({ x: 0, y: 0 });
          window.jiggleForces.push({ x: 0, y: 0 });

          
          var subpixelIndex = (Math.min(Math.floor(y * gridH), baseMapTexture.height - 1) * baseMapTexture.width + Math.min(Math.floor(x * window.gridW), baseMapTexture.width - 1)) * 4;
          var r = dmData[subpixelIndex];
          var b = jmData[subpixelIndex + 2];

          window.damping.push(1.0 / (b / 255.0 * 16.0 + 1));
          window.springiness.push(1.0 / (b / 255.0 * 32.0 + 1));

          window.jiggleStaticFlags.push(b == 0);
          window.jiggleMovement.push((r - 127.0) / 128.0);
        }
      }
      
      window.Mx = null;
      window.My = null;
      window.Mx2 = null;
      window.My2 = null;
    }

    
    function resetJiggleMovementFromDepth(depthMapTexture) {
      console.log('resetJiggleMovementFromDepth');
      let dmData = extractPixelsWithoutPostmultiply(depthMapTexture);

      window.jiggleMovement = [];
      for (var y = 0; y < window.jiggleMeshH; y++) {
        for (var x = 0; x < window.jiggleMeshW; x++) {
          var subpixelIndex = (Math.min(Math.floor(y * gridH), depthMapTexture.height - 1) * depthMapTexture.width + Math.min(Math.floor(x * window.gridW), depthMapTexture.width - 1)) * 4;
          var r = dmData[subpixelIndex];
          window.jiggleMovement.push((r - 127.0) / 128.0);
        }
      }

      window.Mx = null;
      window.My = null;
      window.Mx2 = null;
      window.My2 = null;
    }

    function resetJiggleStrength(JiggleMapTexture) {
      console.log('resetJiggleStrength');
      let jmData = extractPixelsWithoutPostmultiply(JiggleMapTexture);

      window.jiggleStaticFlags = [];
      window.damping = [];
      window.springiness = [];
      for (var y = 0; y < window.jiggleMeshH; y++) {
        for (var x = 0; x < window.jiggleMeshW; x++) {
          var subpixelIndex = (Math.min(Math.floor(y * gridH), JiggleMapTexture.height - 1) * JiggleMapTexture.width + Math.min(Math.floor(x * window.gridW), JiggleMapTexture.width - 1)) * 4;
          var b = jmData[subpixelIndex + 2];

          window.damping.push(1.0 / (b / 255.0 * 16.0 + 1));
          window.springiness.push(1.0 / (b / 255.0 * 32.0 + 1));
          window.jiggleStaticFlags.push(b == 0);
        }
      }


      window.Mx = null;
      window.My = null;
      window.Mx2 = null;
      window.My2 = null;
    }

    function resetJigglePosition() {
      window.jigglePositions = [];
      window.jiggleVelocities = [];
      window.jiggleForces = [];
      
      for (var y = 0; y < window.jiggleMeshH; y++) {
        for (var x = 0; x < window.jiggleMeshW; x++) {
          window.jigglePositions.push({ x: window.gridW * x, y: y * window.gridH });
          window.jiggleVelocities.push({ x: 0, y: 0 });
          window.jiggleForces.push({ x: 0, y: 0 });
        }
      }
      window.Mx = null;
      window.My = null;
      window.Mx2 = null;
      window.My2 = null;
    }



    function resetForce(x, y) {
      window.jiggleForces[y * window.jiggleMeshW + x] = { x: 0, y: 0 };
    }

    function addForce(x, y, addX, addY) {
      var f = window.jiggleForces[y * window.jiggleMeshW + x];
      f.x += addX;
      f.y += addY;
    }

    function addDampingForce(x, y) {
      var v = jiggleVelocities[y * window.jiggleMeshW + x];
      var f = window.jiggleForces[y * window.jiggleMeshW + x];
      f.x -= v.x * window.damping[y * window.jiggleMeshW + x];
      f.y -= v.y * window.damping[y * window.jiggleMeshW + x];
    }


    function update(x, y) {
      var p = window.jigglePositions[y * window.jiggleMeshW + x];
      var v = window.jiggleVelocities[y * window.jiggleMeshW + x];
      var f = window.jiggleForces[y * window.jiggleMeshW + x];

      if (window.jiggleStaticFlags[y * window.jiggleMeshW + x] == false) {
          v.x += f.x;
          v.y += f.y;
          p.x += v.x;
          p.y += v.y;
      }
    }

    function springUpdate(x1, y1, x2, y2) {
      let i1 = x1 + y1 * window.jiggleMeshW;
      let i2 = x2 + y2 * window.jiggleMeshW;
      if (window.jiggleStaticFlags[i1] && window.jiggleStaticFlags[i2]) 
          return;

      let distanceOrigin = (x2 - x1) * window.gridW + (y2 - y1) * window.gridH;
      
      let diff = sub(window.jigglePositions[i1], window.jigglePositions[i2]);
      let distance = len(diff);

      let springiness = (window.springiness[i1] + window.springiness[i2]) / 2.0;

      let springForce = springiness * (distanceOrigin - distance);
      let frcToAdd = tim(diff, 1.0 / distance * springForce);

      addForce(x1, y1, frcToAdd.x, frcToAdd.y);
      addForce(x2, y2, -frcToAdd.x, -frcToAdd.y);
    }


    function len(v) {
      return Math.sqrt(v.x * v.x + v.y * v.y);
    }

    function normalize(v) {
      var l = len(v);
      v.x /= l;
      v.y /= l;
      return v;
    }

    function sub(v1, v2) {
      return { x: v1.x - v2.x, y: v1.y - v2.y }
    }

    function tim(v1, s) {
      v1.x *= s;
      v1.y *= s;
      return v1;
    }

    function renderVertices(vertices) {
      // Drawing lines are very costly
      // Draw minimum number of lines by combining static vertices in a row

      gridGraphics.clear();
      gridGraphics.lineStyle(1, 0xffc2c2, 0.1);

      var w = window.jiggleMeshW;
      var h = window.jiggleMeshH;


      // Horizontal lines
      let lineCount = 0;
      for (var r = 0; r < h; r++) {
        let x = 0;
        gridGraphics.moveTo(vertices[(r * w + x) * 2], vertices[(r * w + x) * 2 + 1]);

        while (x + 1 < w) {
          if (window.jiggleStaticFlags[r * w + x]) {
            let x2 = x;
            while (window.jiggleStaticFlags[r * w + x2 + 1] && x2 + 1 < w) {
              x2++;
            }
            if (x2 != x) {
              gridGraphics.lineTo(vertices[(r * w + x2) * 2], vertices[(r * w + x2) * 2 + 1]);
              lineCount++;
              x = x2;
            } else {
              x++;
              gridGraphics.lineTo(vertices[(r * w + x) * 2], vertices[(r * w + x) * 2 + 1]);
              lineCount++;
            }
          } else {
            x++;
            gridGraphics.lineTo(vertices[(r * w + x) * 2], vertices[(r * w + x) * 2 + 1]);
            lineCount++;
          }
        }
      }

      // Vertical lines
      for (var r = 0; r < w; r++) {
        let y = 0;
        gridGraphics.moveTo(vertices[(r + w * y) * 2], vertices[(r + w * y) * 2 + 1]);

        while (y + 1 < h) {
          if (window.jiggleStaticFlags[r + w * y]) {
            let y2 = y;
            while (window.jiggleStaticFlags[r + w * y2 + w] && y2 + 1 < h) {
              y2++;
            }
            if (y2 != y) {
              gridGraphics.lineTo(vertices[(r + w * y2) * 2], vertices[(r + w * y2) * 2 + 1]);
              y = y2;
            } else {
              y++;
              gridGraphics.lineTo(vertices[(r + w * y) * 2], vertices[(r + w * y) * 2 + 1]);
            }
          } else {
            y++;
            gridGraphics.lineTo(vertices[(r + w * y) * 2], vertices[(r + w * y) * 2 + 1]);
          }
        }
      }
    }



  }


  class BlurFilter extends PIXI.Filter {
    constructor(alpha = 1.0) {
      super(null, blurFrag, { uAlpha: 1, maskMap: PIXI.Texture.EMPTY, depthMap: PIXI.Texture.EMPTY, maskIds: new Array(256) });
      this.alpha = alpha;
    }
    get alpha() {
      return this.uniforms.uAlpha;
    }
    set alpha(value) {
      this.uniforms.uAlpha = value;
    }
    get maskMap() {
      return this.uniforms.maskMap;
    }
    set maskMap(value) {
      this.uniforms.maskMap = value;
    }
    get depthMap() {
      return this.uniforms.depthMap;
    }
    set depthMap(value) {
      this.uniforms.depthMap = value;
    }
    get maskIds() {
      return this.uniforms.maskIds;
    }
    set maskIds(value) {
      this.uniforms.maskIds = value;
    }
    get brushSize() {
      return this.uniforms.brushSize;
    }
    set brushSize(value) {
      this.uniforms.brushSize = value;
    }
    get brushPos() {
      return this.uniforms.brushPos;
    }
    set brushPos(value) {
      this.uniforms.brushPos = value;
    }
    get canvasSize() {
      return this.uniforms.canvasSize;
    }
    set canvasSize(value) {
      this.uniforms.canvasSize = value;
    }
  }
  let blurFrag =
    `
varying vec2 vTextureCoord;

uniform sampler2D uSampler;
uniform float uAlpha;

uniform sampler2D maskMap;
uniform int maskIds[256];


uniform sampler2D depthMap;

uniform vec2 brushSize;
uniform vec2 brushPos;
uniform vec2 canvasSize;

#define MAXDISTANCE 10.0

float getMaskColor(vec2 coord)
{
  return (texture2D(maskMap, (coord * brushSize + brushPos) / canvasSize) * uAlpha)[1];
}

vec4 getBrushColor(vec2 coord)
{
  return (texture2D(uSampler, coord));
}

vec4 getDepthColor(vec2 coord)
{
  return (texture2D(depthMap, (coord * brushSize + brushPos) / canvasSize));
}


bool checkDraw(vec2 coord) {
  float f = getMaskColor(coord);
  highp int index = int(f * 256.0);
  for (int i = 0; i < 256; i++) {
    if (index == i) return maskIds[i] == 1;
  }
  return false;
}

bool checkSelection(vec2 coord) {
  float f = getMaskColor(coord);
  highp int index = int(f * 256.0);
  for (int i = 0; i < 256; i++) {
    if (index == i) return maskIds[i] == 1;
  }
  return false;
}

void main(void)
{
  float pixelW = 1.0 / brushSize[0];
  float pixelH = 1.0 / brushSize[1];

  float count = 0.0;
  gl_FragColor =  vec4(0, 0, 0, 0);

  if (getBrushColor(vTextureCoord)[3] == 1.0 && checkSelection(vTextureCoord)) {
    for (float i = -MAXDISTANCE; i <= MAXDISTANCE; ++i) {
      for (float j = -MAXDISTANCE; j <= MAXDISTANCE; ++j) {
        vec2 c = vec2(vTextureCoord[0] + i * pixelW,  vTextureCoord[1] + j * pixelH);
        if (getBrushColor(c)[3] == 1.0 && checkSelection(c)) {
          gl_FragColor += getDepthColor(c);
          count++;
        }
      }
    }
  }

  gl_FragColor /= count;
}
`;

  class BrushFilter extends PIXI.Filter {
    constructor(alpha = 1.0) {
      super(null, brushFrag, { uAlpha: 1, maskMap: PIXI.Texture.EMPTY, maskIds: new Array(256) });
      this.alpha = alpha;
    }
    get alpha() {
      return this.uniforms.uAlpha;
    }
    set alpha(value) {
      this.uniforms.uAlpha = value;
    }
    get maskMap() {
      return this.uniforms.maskMap;
    }
    set maskMap(value) {
      this.uniforms.maskMap = value;
    }
    get maskIds() {
      return this.uniforms.maskIds;
    }
    set maskIds(value) {
      this.uniforms.maskIds = value;
    }
    get brushSize() {
      return this.uniforms.brushSize;
    }
    set brushSize(value) {
      this.uniforms.brushSize = value;
    }
    get brushPos() {
      return this.uniforms.brushPos;
    }
    set brushPos(value) {
      this.uniforms.brushPos = value;
    }
    get canvasSize() {
      return this.uniforms.canvasSize;
    }
    set canvasSize(value) {
      this.uniforms.canvasSize = value;
    }
  }
  let brushFrag =
    `
varying vec2 vTextureCoord;

uniform sampler2D uSampler;
uniform float uAlpha;

uniform sampler2D maskMap;
uniform int maskIds[256];

uniform vec2 brushSize;
uniform vec2 brushPos;
uniform vec2 canvasSize;


float getMaskColor(vec2 coord)
{
  return (texture2D(maskMap, (coord * brushSize + brushPos) / canvasSize) * uAlpha)[1];
}

bool checkSelection(vec2 coord) {
  float f = getMaskColor(coord);
  highp int index = int(f * 256.0);
  for (int i = 0; i < 256; i++) {
    if (index == i) return maskIds[i] == 1;
  }
  return false;
}

void main(void)
{
  if (checkSelection(vTextureCoord)) {
    gl_FragColor = texture2D(uSampler, vTextureCoord) * uAlpha;
  } else {
    gl_FragColor =  vec4(0, 0, 0, 0);
  }
}
`;

  let displacementFrag =
    `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 offset;
uniform vec2 pan;
uniform float zoom;
uniform int displayMode;

// POM refinement: 0 = default 3.0x overshoot, 1 = legacy 1.5x overshoot,
// 2 = secant + internal-cliff back-side.
uniform int pomMode;

// 0 = replace transparent pixels with the purple editor backdrop (legacy
// single-layer view).  1 = keep the layer's own alpha so layers can be
// composited over each other and over the backdrop.
uniform int alphaOnly;

uniform sampler2D uSampler;
uniform sampler2D baseMap;
uniform sampler2D displacementMap;

uniform sampler2D jiggleMap;
uniform int jiggleMapMode;

uniform sampler2D maskMap;
uniform int selectedMaskId;
uniform float maskColors[768]; // 3 channels (RGB) * 256
uniform int maskMapMode;

uniform float textureScale;
uniform vec2 textureSize;
uniform float textureWidth;
uniform float textureHeight;
uniform float frameWidth;
uniform float frameHeight;
uniform vec2 canvasSize;

uniform vec4 filterArea;
uniform vec4 filterClamp;

uniform float quality;


varying vec2 vTextureCoord;
varying vec4 vColor;
uniform vec4 dimensions;
uniform vec2 mapDimensions;
uniform float scale;
uniform float focus;


vec2 mapPan(vec2 coord)
{
    return vec2((coord[0]  + pan[0] / textureWidth / textureScale) / zoom,
                (coord[1] + pan[1] / textureHeight / textureScale) / zoom);
}

vec2 mapCoord2(vec2 coord)
{
    return vec2(coord[0] * frameWidth / textureWidth / textureScale,
                coord[1] * frameHeight / textureHeight / textureScale);
}


vec2 textureDiffuseCoor(vec2 coord)
{
    vec2 c = coord;
    vec2 scale = textureSize * ( min(canvasSize[0] / textureSize[0], canvasSize[1] / textureSize[1]) );

    c -= 0.5;                   // Normalize
    c = c * canvasSize + pan;   // Convert to pixel count, where origin is the center
    c /= scale;

    c /= zoom;
    c += 0.5;                   // Unnormalize

    return c;
}

vec4 textureDiffuseNoBg(vec2 coord)
{
    vec2 c = textureDiffuseCoor(coord);

    if (c[0] <= 0.0 || c[0] >= 1.0 || c[1] <= 0.0 || c[1] >= 1.0)
    {
        return vec4(0.0);
    }
    else
    {
        return texture2D(baseMap, c);
    }
}


vec4 textureDiffuse(vec2 coord)
{
    vec4 withoutBg = textureDiffuseNoBg(coord);

    if (alphaOnly == 1)
    {
        return withoutBg;
    }

    return withoutBg * withoutBg[3] + vec4(0.5, 0.5, 1.0, 1.0) * (1.0 - withoutBg[3]);
}

vec4 textureDepth(vec2 coord)
{
    vec2 c = coord;

    vec2 scale = textureSize * ( min(canvasSize[0] / textureSize[0], canvasSize[1] / textureSize[1]) );

    c -= 0.5;                   // Normalize
    c = c * canvasSize + pan;   // Convert to pixel count, where origin is the center
    c /= scale;

    c /= zoom;
    c += 0.5;                   // Unnormalize


    if (c[0] <= 0.0 || c[0] >= 1.0 || c[1] <= 0.0 || c[1] >= 1.0)
    {
        return vec4(0.0, 0.0, 0.0, 0.0);
    }
    return texture2D(displacementMap, c);
}

// Depth is stored as 16 bits split across R (high byte) and G (low byte):
// v16 = R*256 + G, normalised back to 0..1.  R alone is still the coarse
// 8-bit map, so older assets keep working.
float textureDepth16(vec2 coord)
{
    vec4 d = textureDepth(coord);
    return (d.r * 256.0 + d.g) / 257.0;
}

float sampleNormalDepth(vec2 coord, float fallback)
{
    if (textureDiffuseNoBg(coord).a < 0.5)
    {
        return fallback;
    }
    float d = textureDepth16(coord);
    if (d <= 0.001 || abs(d - fallback) > 0.015)
    {
        return fallback;
    }
    return d;
}

vec4 normal(vec2 coord)
{
    if (textureDiffuseNoBg(coord)[3] < 1.0)
    {
        return vec4(0.5, 0.5, 1.0, 1.0);
    }

    float fit = min(canvasSize[0] / textureSize[0], canvasSize[1] / textureSize[1]);
    vec2 lineW = vec2(0.0005 * fit * zoom, 0.0);
    vec2 lineH = vec2(0.0, 0.0005 * fit * zoom);

    float centerD = textureDepth16(coord);
    float leftD = sampleNormalDepth(coord - lineW, centerD);
    float rightD = sampleNormalDepth(coord + lineW, centerD);
    float upD = sampleNormalDepth(coord - lineH, centerD);
    float downD = sampleNormalDepth(coord + lineH, centerD);

    return vec4(0.5, 0.5, 1.0, 1.0) + vec4(leftD - rightD, upD - downD, 0.0, 0.0) * 100.0;
}

vec4 normalMixed(vec2 coord)
{
    return textureDiffuse(coord)  - vec4(0.5, 0.5, 1.0, 1.0) + normal(coord);
}

const float dmin = 0.0;
const float dmax = 1.0;

// sqrt(2)
#define MAXOFFSETLENGTH 1.41421356
// 10 * 1.1
#define MAXZOOM 11.0

#define MAXSTEPS 600.0


float fit = min(canvasSize[0] / textureSize[0], canvasSize[1] / textureSize[1]);
float steps = min(600.0, max(MAXSTEPS *length(offset  / fit), 30.0)) * quality;

float samplePomDepth(vec2 p)
{
    // Only treat truly transparent pixels (alpha == 0) as empty space; keeping
    // semi-transparent anti-aliased edge pixels (0 < a < 0.5) at their depth
    // prevents them from detaching and rendering as a flat outline at depth 0.
    // Raw heightfield is kept for displayMode == 3 (cursor offset lookup).
    if (displayMode != 3 && textureDiffuseNoBg(p).a <= 0.004)
    {
        return dmin;
    }
    return clamp(textureDepth16(p), dmin, dmax);
}

vec4 sampleDisplayColor(vec2 coord, bool skipNormal)
{
    if (displayMode == 0)
    {
        return textureDiffuseNoBg(coord);
    }
    if (displayMode == 1)
    {
        vec4 n = normal(coord);
        n.a = textureDiffuseNoBg(coord).a;
        return n;
    }
    if (displayMode == 2 && !skipNormal)
    {
        vec4 base = textureDiffuseNoBg(coord);
        vec4 n = normal(coord);
        return vec4(base.rgb - vec3(0.5, 0.5, 1.0) + n.rgb, base.a);
    }
    return textureDiffuseNoBg(coord);
}

vec4 applyEditorOverlays(vec4 col, vec2 coord)
{
    vec4 outColor = col;
    if (jiggleMapMode == 1)
    {
        float jiggleStr = texture2D(jiggleMap, textureDiffuseCoor(coord))[2];
        if (jiggleStr != 0.0)
        {
            outColor[0] /= 2.0;
            outColor[0] += jiggleStr / 2.0;
            outColor[1] /= 2.0;
            outColor[1] += 0.5 - jiggleStr / 2.0;
        }
    }

    if (maskMapMode == 1)
    {
        float maskId = texture2D(maskMap, textureDiffuseCoor(coord))[1];
        int j = int(1. * floor(maskId * 256.0 + 0.5));

        for (int i = 0; i < 256; i++)
        {
            if (i == j && selectedMaskId != i)
            {
                vec4 maskCol = vec4(maskColors[3 * i], maskColors[3 * i + 1], maskColors[3 * i + 2], 1.);
                outColor = outColor * 0.33 + maskCol * 0.64;
            }
        }
    }
    return outColor;
}

void main(void)
{
    vec2 scale2 = scale * vec2(textureHeight / frameWidth,
                              textureWidth / frameHeight )
                  * vec2(1, -1);
    mat2 baseVector =
        mat2(vec2((0.5 - focus) * (offset * zoom * fit) - (offset * zoom * fit) / 2.0) * scale2,
            vec2((0.5 - focus) * (offset * zoom * fit) + (offset * zoom * fit) / 2.0) * scale2);


    vec2 pos = (vTextureCoord);
    mat2 vector = baseVector;

    float dstep = 1.0 / (steps - 1.0);
    vec2 vstep = (vector[1] - vector[0]) / vec2((steps - 1.0));

    vec2 texelInCoord = vec2(fit * zoom) / max(canvasSize, vec2(1.0));
    vec2 vstepTex = vstep / max(texelInCoord, vec2(0.000001));
    float texelStep = length(vstepTex);
    float tiltFactor = smoothstep(0.02, 0.45, length(offset));
    vec2 backDirTex = texelStep > 0.0001 ? (vstepTex / texelStep) : vec2(0.0, 1.0);

    vec2 posSumLast = pos + vector[1];
    vec2 posSumPrev = posSumLast;
    vec2 posSum = posSumLast;

    float weigth = 1.0;
    float dpos = 1.0;
    float dposLast = 1.0;

    float depthLast = dmin;
    float depthPrev = dmin;
    float depthHit = dmin;
    bool hit = false;
    bool wasAbove = true;
    float cliffThickness = dstep * 1.5;

    int cliffCount = 0;
    vec2 cliffCoord0 = vec2(0.0);
    float cliffAlpha0 = 0.0;
    vec2 cliffCoord1 = vec2(0.0);
    float cliffAlpha1 = 0.0;

    // GLSL ES 1.00 requires a constant loop bound.  Use MAXSTEPS (600) and
    // break early once the ray has marched the computed number of steps or
    // hit the surface.
    for (int i = 0; i < int(MAXSTEPS); ++i)
    {
        if (float(i) >= steps) break;
        vec2 vpos = pos + vector[1] - float(i) * vstep;
        dpos = 1.0 - float(i) * dstep;
        float depth = samplePomDepth(vpos);

        if (dpos > depth)
        {
            if (!wasAbove)
            {
                posSumPrev = vpos;
                depthPrev = depth;
            }
            else
            {
                posSumPrev = posSumLast;
                depthPrev = depthLast;
            }
            wasAbove = true;
            posSumLast = vpos;
            depthLast = depth;
            dposLast = dpos;
        }
        else if (wasAbove)
        {
            // Reject vertical silhouette cliffs entered from transparent space
            // below the foreground surface so the 1 px outline does not smear
            // across the background.
            if (displayMode != 3 && depthLast <= 0.001 && (depth - dpos) > cliffThickness)
            {
                wasAbove = false;
                continue;
            }

            // Treat extreme internal depth cliffs as a semi-transparent layer
            // sampled from the background side and continue tracing the ray
            // behind the foreground surface.
            if (displayMode != 3 && depthLast > 0.001 && cliffCount < 2 && tiltFactor > 0.001)
            {
                bool midCliffStep = (depthPrev > 0.001) && ((depthLast - depthPrev) > 0.025);
                float floorDepth = midCliffStep ? depthPrev : depthLast;
                vec2 cliffCenter = midCliffStep ? posSumPrev : posSumLast;

                if ((depth - floorDepth) > 0.015)
                {
                    float aheadDepth = max(depth, samplePomDepth(vpos - backDirTex * texelInCoord * 2.5));
                    float cliffJump = aheadDepth - floorDepth;
                    float cliffSpan = (midCliffStep ? texelStep : 0.0) + max(texelStep, 1.0) + 2.5;
                    float cliffSlope = cliffJump / cliffSpan;
                    float cliffSeverity = tiltFactor * smoothstep(0.05, 0.16, cliffJump) * smoothstep(0.02, 0.055, cliffSlope);
                    float aboveBottom = max(dposLast - floorDepth, 0.0);
                    float fadeSpan = clamp(cliffJump, 0.06, 0.26);
                    float tFade = clamp(aboveBottom / fadeSpan, 0.0, 1.0);
                    float oneMinusT = 1.0 - tFade;
                    float cliffFade = oneMinusT * oneMinusT * oneMinusT; // 1.0 at base, 0.5 at t=0.206, 0.0 at t=1.0
                    float layerAlpha = mix(1.0, cliffFade, cliffSeverity);

                    if (layerAlpha < 0.99)
                    {
                        if (layerAlpha > 0.005)
                        {
                            if (cliffCount == 0)
                            {
                                cliffCoord0 = cliffCenter;
                                cliffAlpha0 = layerAlpha;
                            }
                            else
                            {
                                cliffCoord1 = cliffCenter;
                                cliffAlpha1 = layerAlpha;
                            }
                            cliffCount++;
                        }
                        wasAbove = false;
                        continue;
                    }
                }
            }

            posSum = vpos;
            depthHit = depth;
            weigth = (depth - dposLast) / dstep;
            hit = true;
            break;
        }
    };

    bool validHit = hit && depthHit > 0.001;

    // Never draw a miss or a hit on the depth == 0 background floor (prevents
    // stray semi-transparent outline pixels from appearing flattened at z = 0).
    if (!validHit && cliffCount == 0 && displayMode != 3)
    {
        if (alphaOnly == 1)
        {
            gl_FragColor = vec4(0.0);
        }
        else
        {
            gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0);
        }
        return;
    }

    vec2 coord = posSum;
    if (displayMode == 3 || validHit)
    {
        if (pomMode == 2)
        {
            if (depthLast > 0.001 && (depthHit - dpos) > dstep * 2.5)
            {
                // Internal steep depth cliff: sample the farther/background side
                // instead of stretching the closer foreground outline across it.
                coord = posSumLast;
            }
            else if (depthLast <= 0.001)
            {
                coord = posSum;
            }
            else
            {
                float before = max(dposLast - depthLast, 0.0);
                float after = max(depthHit - dpos, 0.0);
                float denom = before + after;
                float t = denom > 0.000001 ? clamp(before / denom, 0.0, 1.0) : 0.5;
                coord = mix(posSumLast, posSum, t);
            }
        }
        else
        {
            float maxOvershoot = (pomMode == 1) ? 1.5 : 3.0;
            float overshoot = clamp(weigth * 0.5 + 0.5, 0.0, maxOvershoot);
            coord = (posSum - posSumLast) * -overshoot + posSum;
        }
    }

    if (displayMode == 3)
    {
        vec2 originCoor = (textureDiffuseCoor(coord) - textureDiffuseCoor(pos)) + 0.5;
        gl_FragColor = vec4(
          1. / 256. * floor(originCoor[0] * 256.0 + 0.5),
          1. / 256. * floor(originCoor[1] * 256.0 + 0.5),
          0.5 + 256. * (originCoor[0]  - (1. / 256. * floor(originCoor[0] * 256.0 + 0.5))),
          0.5 + 256. * (originCoor[1]  - (1. / 256. * floor(originCoor[1] * 256.0 + 0.5))));
        return;
    }

    vec4 accum = vec4(0.0);
    float transmittance = 1.0;

    if (cliffCount >= 1)
    {
        vec4 c0 = sampleDisplayColor(cliffCoord0, true);
        c0 = applyEditorOverlays(c0, cliffCoord0);
        float a0 = c0.a * cliffAlpha0;
        accum.rgb += transmittance * c0.rgb * a0;
        accum.a += transmittance * a0;
        transmittance *= (1.0 - a0);
    }

    if (cliffCount >= 2 && transmittance > 0.01)
    {
        vec4 c1 = sampleDisplayColor(cliffCoord1, true);
        c1 = applyEditorOverlays(c1, cliffCoord1);
        float a1 = c1.a * cliffAlpha1;
        accum.rgb += transmittance * c1.rgb * a1;
        accum.a += transmittance * a1;
        transmittance *= (1.0 - a1);
    }

    if (validHit && transmittance > 0.001)
    {
        vec4 surf = sampleDisplayColor(coord, false);
        surf = applyEditorOverlays(surf, coord);
        accum.rgb += transmittance * surf.rgb * surf.a;
        accum.a += transmittance * surf.a;
    }

    if (alphaOnly == 1)
    {
        // The layer texture is composited later; accum is already premultiplied
        // so a simple src + dst * (1 - a) blend works in the composite pass.
        gl_FragColor = accum;
    }
    else
    {
        gl_FragColor = vec4(accum.rgb + vec3(0.5, 0.5, 1.0) * (1.0 - accum.a), 1.0);
    }
}`;

  // Maximum number of layers the composite shader can sample, counting the
  // active (top) layer.  One texture unit is reserved for the filter's own
  // input, so keep this at 6.  The active layer occupies one slot, so at most
  // MAX_COMPOSITE_LAYERS - 1 extra layer render targets are created.
  const MAX_COMPOSITE_LAYERS = 6;

  // Stacks the per-layer premultiplied RGBA textures (bottom to top) over an
  // opaque backdrop.  Written by hand (no dynamic sampler arrays) because
  // GLSL ES 1.00 cannot index sampler arrays with a loop counter.
  let compositeFrag =
    `precision mediump float;
varying vec2 vTextureCoord;

uniform sampler2D bgMap;
uniform sampler2D layer0;
uniform sampler2D layer1;
uniform sampler2D layer2;
uniform sampler2D layer3;
uniform sampler2D layer4;
uniform sampler2D layer5;
uniform int layerCount;

void main(void)
{
    vec3 col = texture2D(bgMap, vTextureCoord).rgb;

    if (layerCount > 0) { vec4 l = texture2D(layer0, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }
    if (layerCount > 1) { vec4 l = texture2D(layer1, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }
    if (layerCount > 2) { vec4 l = texture2D(layer2, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }
    if (layerCount > 3) { vec4 l = texture2D(layer3, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }
    if (layerCount > 4) { vec4 l = texture2D(layer4, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }
    if (layerCount > 5) { vec4 l = texture2D(layer5, vTextureCoord); col = l.rgb + col * (1.0 - l.a); }

    gl_FragColor = vec4(col, 1.0);
}`;
}
init();


/*

A Custom Algorithm to preserve sub-optimal history snapshots effciently

Issue:
Without any cache snapshot, undoing in the canvas requires redrawing everything starting from the first step.
Adding cached snapshots (aka keyframes) will reduce the need of redrawing everything from beginning.
However, it is not ideal to snapshot after every new drawing step due to storage/memory space issue.

Goal:
Is to maintain only O(log(n)) amount of snapshots across n steps of history.
DO NOT rebuild all snapshots for every new step added. At most delete one old snapshots.


A step is considered a good snapshot position if:
a) its distance to previous snapshot is BIG (i.e. if no snapshot here, high cost to rebuild the stage if user want to undo to this step); and
b) its distance to final step is SMALL (i.e. more recent = user more likely to undo to this step)

Weight A and B the fairly the same

Condition to keep a snapshot:

                        {a} / {b}     > C    // Where C is a configurable constant
>> (distance to previous 1) / (n - i) > 0.5  // Set C to be 0.5
>>                       3 i - 2 j    >  n   // Where j is the index of previous snapshot, j < i


Code:


let cache = [];

for (let n = 1; n <= 50; n++) { // Add 50 steps one by one
  cache.push(n);
  let j = 0; // j is the position of the previous cached object. must older than current position
  for (let k = 0; k < cache.length; k++) {
  let i = cache[k];
    if (3 * i - 2 * j  <=  n) {
      cache = cache.filter(e => e !== i); // delete this cache
      break; // for each new step, it will at most delete one old cache
    } else {
      j = i;
    }
  }
  console.log(cache);
}


result:
[1]
[1,2]
[2,3]
[2,3,4]
[2,4,5]
[4,5,6]
[4,6,7]
[4,6,7,8]
[4,6,8,9]
[4,8,9,10]
[4,8,10,11]
[8,10,11,12]



*/