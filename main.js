///// INTEGRATING ALL DATASETS ///// 
// If this page lives one folder above the data, use "ReleventDatasets/"; change it if the CSVs are elsewhere.
const DATA_DIR = "ReleventDatasets/";

// One entry per CSV. name = label in the menus, palette = color family, symbol = marker shape.
const CELL_TYPES = [
  { name: "MCF10A",  file: "GT_FLD_102.csv", palette: d3.interpolateBlues,   symbol: d3.symbolCircle },
  { name: "HEK239T", file: "GT_FLD_5.csv",   palette: d3.interpolateOranges, symbol: d3.symbolSquare },
  { name: "U87",     file: "GT_FLD_3.csv",   palette: d3.interpolateGreens,  symbol: d3.symbolTriangle },
];

// ---- Settings ----
const TRAIL_LEN = 3;              // previous frames kept in each trail
const MAX_JUMP = 200;             // steps longer than this (data units) restart a trail
const FRAME_MS = 100;             // milliseconds each frame is shown during playback
const DIM_UNSELECTED = true;      // fade every other track while one is selected
const FG = "var(--fg, white)";    // theme colors for the box plot and polar chart
const BG = "var(--bg, black)";
const STEP = "#FFB000";           // color of the "current step" marker on the box plot
const ALIGN_START_FRAMES = false; // true = shift each CSV so its own first frame becomes frame 0 (see console table / group headers)
const SHOW_SPLIT_DOTS = true;     // splits chart: true = also draw a colored dot for every track outside the box (click one to select that track)

// An empty CSV cell must become NaN (not 0) so it can be filtered out.
const num = v => (v === "" || v == null) ? NaN : +v;

// IS_DIVISION is written as True/False in the CSVs
const isTrue = v => String(v).trim().toLowerCase() === "true";

const parseRow = d => ({
  frame: +d.frame_t,
  frameNext: num(d.frame_t_plus_1),
  cellId: +d.cell_id,
  track: +d.track_id,
  x: +d.position_x_t,
  y: +d.position_y_t,
  displacement: num(d.DISPLACEMENT),
  isDivision: isTrue(d.IS_DIVISION),
});

const frameBisect = d3.bisector(d => d.frame); // tracks are sorted by frame

// Keep only the points after the most recent big jump
function lastSegment(pts) {
  let start = 0;
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) > MAX_JUMP) start = i;
  }
  return pts.slice(start);
}

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

// deg: 0 = east, counter-clockwise (the way the polar chart draws it)
function compassName(deg) {
  const heading = (((90 - deg) % 360) + 360) % 360; // clockwise from north
  return COMPASS[Math.round(heading / 22.5) % 16];
}

const infoTable = rows =>
  `<table><tr><td colspan="2" style="text-align: center;"><b>Information</b></td></tr>` +
  rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("") +
  `</table>`;

// The move that brought the cell to frame f (frame f-1 -> f): the newest segment of its trail.
// The polar chart draws it and the box plot marks its distance, so both read the same object.
// status: "ok" (has a move), "none" (cell is here but no recorded move into this frame),
//         "absent" (track doesn't exist at frame f)
function stepInto(track, f) {
  const pts = track.pts;
  const i = frameBisect.left(pts, f);
  const cur = pts[i] && pts[i].frame === f ? pts[i] : null;
  if (!cur) return { status: "absent" };
  const prev = pts[i - 1];
  if (!prev || prev.frameNext !== f) return { status: "none" };

  // Direction comes from the same x/y the map plots; the map's y points down, so flip dy.
  const dx = cur.x - prev.x, dy = cur.y - prev.y;
  return {
    status: "ok",
    from: prev.frame,
    to: cur.frame,
    cellId: cur.cellId,
    moved: dx !== 0 || dy !== 0,
    angle: Math.atan2(-dy, dx) * 180 / Math.PI,   // 0° = east, counter-clockwise
    distance: Number.isFinite(prev.displacement) ? prev.displacement : Math.hypot(dx, dy),
  };
}

/// Box plot (stats over the whole life of the selected track) ///
function createBoxPlot(tracks) {
  // Keyed by t.key ("type|id") because track ids can repeat across cell types
  const statsById = new Map();
  tracks.forEach(t => {
    const values = t.pts.map(d => d.displacement).filter(Number.isFinite).sort(d3.ascending);
    if (!values.length) return; // no usable data for this track

    const q1 = d3.quantileSorted(values, 0.25);
    const median = d3.quantileSorted(values, 0.50);
    const q3 = d3.quantileSorted(values, 0.75);
    const iqr = q3 - q1;
    const lowerBound = q1 - 1.5 * iqr;
    const upperBound = q3 + 1.5 * iqr;

    statsById.set(t.key, {
      q1, median, q3,
      mean: d3.mean(values),
      max: d3.max(values),
      lowerWhisker: d3.min(values.filter(v => v >= lowerBound)),
      upperWhisker: d3.max(values.filter(v => v <= upperBound)),
      outliers: values.filter(v => v < lowerBound || v > upperBound),
    });
  });

  const container = d3.select("#box-chart").html("");
  const rect = container.node().getBoundingClientRect();
  // const width = rect.width || 480, height = rect.height || 320;
  const width = rect.width || 400, height = rect.height || 300;
  const margin = { top: 30, right: 30, bottom: 60, left: 80 };

  const svg = container.append("svg").attr("width", width).attr("height", height);
  const xAxisG = svg.append("g").attr("transform", `translate(0,${height - margin.bottom})`);
  const yAxisG = svg.append("g").attr("transform", `translate(${margin.left},0)`);
  const boxG = svg.append("g");
  const stepG = svg.append("g");   // dashed line for the step the polar chart is showing
  const info = d3.select(container.node().parentNode)
    .insert("div", "#box-chart")
    .style("margin", "12px 0");

  let track = null;      // selected track (null = none)
  let stat = null;       // its stats (null = none selected or no usable data)
  let yScale = null;
  let distance = NaN;    // distance of the step currently shown in the polar chart (NaN = none)

  // Where the current step falls among all of this track's steps
  function where(v, s) {
    if (v > s.upperWhisker) return "outlier, above upper whisker";
    if (v < s.lowerWhisker) return "outlier, below lower whisker";
    if (v > s.q3) return "above the box";
    if (v < s.q1) return "below the box";
    return "inside the box";
  }

  function renderInfo() {
    // info.html(infoTable([
    //     ["Upper whisker", stat ? stat.upperWhisker.toFixed(2) : "NA"],
    //     ["3rd quartile", stat ? stat.q3.toFixed(2) : "NA"],
    //     ["Median", stat ? stat.median.toFixed(2) : "NA"],
    //     ["Mean", stat ? stat.mean.toFixed(2) : "NA"],
    //     ["1st quartile", stat ? stat.q1.toFixed(2) : "NA"],
    //     ["Lower whisker", stat ? stat.lowerWhisker.toFixed(2) : "NA"],
    //     ["Current step",
    //     stat && Number.isFinite(distance)
    //         ? `${distance.toFixed(2)} (${where(distance, stat)})`
    //         : "NA"
    //     ],
    // ]));
  }

  function drawStep() {
    stepG.selectAll("*").remove();
    if (!stat || !Number.isFinite(distance)) return;
    const yy = yScale(distance);
    stepG.append("line")
      .attr("x1", margin.left).attr("x2", width - margin.right)
      .attr("y1", yy).attr("y2", yy)
      .attr("stroke", STEP).attr("stroke-width", 2).attr("stroke-dasharray", "6 4");
    stepG.append("text")
      .attr("x", width - margin.right).attr("y", yy - 6)
      .attr("text-anchor", "end").attr("font-size", "14px").attr("fill", STEP)
      .text(`${distance.toFixed(2)}`);
  }

  function clear() {
    boxG.selectAll("*").remove();
    xAxisG.selectAll("*").remove();
    yAxisG.selectAll("*").remove();
    yScale = null;
  }

  function drawBox() {
    const label = "";

    // y scale fits the selected track's largest value
    const y = yScale = d3.scaleLinear()
      .domain([0, (stat.max || 1) * 1.1])
      .range([height - margin.bottom, margin.top])
      .nice();
    yAxisG.call(d3.axisLeft(y));

    const x = d3.scaleBand()
      .domain([label])
      .range([margin.left, width - margin.right])
      .padding(0.4);
    xAxisG.call(d3.axisBottom(x).tickSize(0).tickPadding(10));

    const boxWidth = Math.min(x.bandwidth(), 120);
    boxG.selectAll("*").remove();
    const g = boxG.append("g").attr("transform", `translate(${x(label) + x.bandwidth() / 2},0)`);

    // Whisker line
    g.append("line")
      .attr("y1", y(stat.lowerWhisker)).attr("y2", y(stat.upperWhisker))
      .attr("stroke", FG).attr("stroke-width", 2);

    // Whisker caps
    [stat.lowerWhisker, stat.upperWhisker].forEach(v => {
      g.append("line")
        .attr("x1", -boxWidth / 8).attr("x2", boxWidth / 8)
        .attr("y1", y(v)).attr("y2", y(v))
        .attr("stroke", FG).attr("stroke-width", 2);
    });

    // Box
    g.append("rect")
      .attr("x", -boxWidth / 2).attr("width", boxWidth)
      .attr("y", y(stat.q3)).attr("height", y(stat.q1) - y(stat.q3))
      .attr("fill", FG).attr("stroke", FG);

    // Median
    g.append("line")
      .attr("x1", -boxWidth / 2).attr("x2", boxWidth / 2)
      .attr("y1", y(stat.median)).attr("y2", y(stat.median))
      .attr("stroke", BG).attr("stroke-width", 2);

    // Mean
    g.append("circle").attr("cy", y(stat.mean)).attr("r", 5).attr("fill", BG);

    // Outliers
    g.selectAll(".outlier").data(stat.outliers).join("circle")
      .attr("class", "outlier")
      .attr("cy", v => y(v)).attr("r", 3)
      .attr("fill", "none").attr("stroke", FG).attr("stroke-width", 2);

    svg.selectAll(".tick text").style("font-size", "18px");
  }

  return {
    // Selected track changed (t = null clears the chart)
    update(t) {
      track = t;
      stat = t ? statsById.get(t.key) || null : null;
      distance = NaN;
      if (stat) drawBox(); else clear();
      renderInfo();
      drawStep();
    },

    // Show or hide the chart together with its info line
    setVisible(on) {
      container.style("display", on ? null : "none");
      info.style("display", on ? null : "none");
    },

    // Every render: mark the step the polar chart is showing (step = null removes the marker)
    mark(step) {
      distance = step && step.status === "ok" ? step.distance : NaN;
      renderInfo();
      drawStep();
    },
  };
}

/// Polar direction chart (follows the map's frame; no controls of its own) ///
function createDirectionChart() {
  const width = 500, height = 500;
  const centerX = width / 2, centerY = height / 2;
  const maxRadius = 150;

  const container = d3.select("#direction-chart").html("")
    .style("display", "flex")
    .style("flex-direction", "column")
    .style("align-items", "center")
    .style("gap", "10px");

  const svg = container.append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("width", "100%");
  const info = container.append("div")
    .style("margin", "12px 0");

  // Compass labels (N at the top, like the map)
  COMPASS.forEach((direction, i) => {
    const angle = i * Math.PI / 8;
    svg.append("text")
      .attr("x", centerX + (maxRadius + 25) * Math.sin(angle))
      .attr("y", centerY - (maxRadius + 25) * Math.cos(angle))
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("fill", FG)
      .text(direction);
  });

  // Arrow marker (refX = 10 puts the arrow tip exactly at the end of the line, i.e. on the data value)
  svg.append("defs").append("marker")
    .attr("id", "arrow")
    .attr("viewBox", "0 0 10 10")
    .attr("refX", 10).attr("refY", 5)
    .attr("markerWidth", 6).attr("markerHeight", 6)
    .attr("orient", "auto")
    .append("path").attr("d", "M 0 2 L 10 5 L 0 8 z").attr("fill", FG);

  // Center point
  svg.append("circle").attr("cx", centerX).attr("cy", centerY).attr("r", 4).attr("fill", FG);

  // Radius = distance moved. The rings are labelled in the same units, and 100% = this track's largest step.
  const scale = d3.scaleLinear().domain([0, 1]).range([0, maxRadius]);
  let track = null;

  function updateRings() {
    svg.selectAll(".distance-ring, .distance-label").remove();
    [0.2, 0.4, 0.6, 0.8, 1].forEach(p => {
      const radius = maxRadius * p;
      svg.append("circle").attr("class", "distance-ring")
        .attr("cx", centerX).attr("cy", centerY).attr("r", radius)
        .attr("fill", "none").attr("stroke", "currentColor").attr("stroke-opacity", 0.25);
      svg.append("text").attr("class", "distance-label")
        .attr("x", centerX + 5).attr("y", centerY - radius).attr("dy", "-3px")
        .attr("fill", FG).attr("font-size", "11px").attr("text-anchor", "start")
        .text(scale.invert(radius).toFixed(2));
    });
  }

  function drawMovement(angleDeg, distance) {
    const a = angleDeg * Math.PI / 180;
    const r = scale(distance);
    svg.append("line").attr("class", "movement")
      .attr("x1", centerX).attr("y1", centerY)
      .attr("x2", centerX + r * Math.cos(a)).attr("y2", centerY - r * Math.sin(a))
      .attr("stroke", FG).attr("stroke-width", 3)
      .attr("marker-end", "url(#arrow)");
  }

  return {
    // Selected track changed (t = null clears the chart)
    update(t) {
      track = t;
      svg.selectAll(".movement").remove();

      // A selected track gets its own displacement scale; None gets 0–1.
      const maxDisplacement = t
        ? (d3.max(t.pts, d => d.displacement) || 1)
        : 1;

      scale.domain([0, maxDisplacement]);
      updateRings();
    },

    // Show or hide the chart together with its info line
    setVisible(on) {
      container.style("display", on ? "flex" : "none");
    },

    // Every render: show the step into the current frame (from stepInto)
    show(step) {
      svg.selectAll(".movement").remove();
      // Default values when no usable cell data exists
      let frame = "NA";
      let direction = "NA";
      let angle = "NA";
      let distance = "NA";
      let cellId = "NA";

      // Only populate values when a valid movement exists
      if (track && step && step.status === "ok") {
        frame = `${step.from} → ${step.to}`;
        direction = step.moved ? compassName(step.angle) : "none";
        angle = step.moved ? `${step.angle.toFixed(2)}°` : "NA";
        distance = step.distance.toFixed(2);
        cellId = step.cellId;

        if (step.moved) {
          drawMovement(step.angle, step.distance);
        }
      }

      // Always render the information table
      // info.html(infoTable([
      //     ["Frame:", frame],
      //     ["Direction:", direction],
      //     ["Angle:", angle],
      //     ["Distance:", distance],
      //     ["Cell ID:", cellId],
      // ]));
    },
  };
}

/// Splits chart: box plot of every track's cumulative split count up to the current frame ///
// Ported from visualization.js / data.js. A "split" is a CSV row whose IS_DIVISION is true.
// It is drawn wide, directly under the map (see the splits chart host in init()).
const SPLIT_CHART = {
  width: 1000, height: 190,                      // same viewBox width as the map, so it scales with it
  margin: { top: 30, right: 16, bottom: 58, left: 46 },   // same side margins as the map; bottom leaves room for the axis and the numbers row
  boxHeight: 40,
  dotRadius: 5,
};

// Quartiles for the box, with whiskers that run all the way to the smallest and largest value.
// Split counts are mostly 0 with a few higher tracks, so q1 and q3 often collapse onto 0 and the usual
// 1.5 × IQR fences would turn every track that has split into an "outlier" outside the plot.
// Here those tracks are part of the plot instead: the whisker reaches them and each one is a dot on it.
// records: [{ key, id, type, color, value }, ...]
function splitBoxStats(records) {
  const sorted = records.map(r => r.value).sort(d3.ascending);
  if (!sorted.length) return null;

  const q1 = d3.quantileSorted(sorted, 0.25);
  const median = d3.quantileSorted(sorted, 0.50);
  const q3 = d3.quantileSorted(sorted, 0.75);

  return {
    q1, median, q3,
    mean: d3.mean(sorted),
    whiskerMin: sorted[0],
    whiskerMax: sorted[sorted.length - 1],
    beyond: records.filter(r => r.value < q1 || r.value > q3),   // tracks outside the box
  };
}

// onSelect(key) is called with a track key when one of its dots is clicked.
function createSplitsChart(container, onSelect) {
  const { width, height, margin, boxHeight, dotRadius } = SPLIT_CHART;
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const centerY = margin.top + innerH / 2;
  const axisY = margin.top + innerH;
  const tip = d3.select("#tip");
  let tipOpen = false;   // true while one of this chart's dots is showing the tooltip

  container.html("");
  const svg = container.append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("width", "100%")
    .style("display", "block");

  return {
    // Every render: records = [{ key, id, type, color, value }], one per track = splits so far.
    // selectedKey = the selected track's key (or null); its dot is drawn larger with a heavier outline.
    show(records, selectedKey) {
      svg.selectAll("*").remove();
      // Redrawing replaces the dot under the mouse, so its mouseleave would never fire
      if (tipOpen) { tip.style("opacity", 0); tipOpen = false; }

      svg.append("text")
        .attr("x", margin.left).attr("y", 16)
        .attr("fill", FG).attr("font-size", 14)
        .text("Splits per track (cumulative)");

      const box = splitBoxStats(records);
      if (!box) return;

      const [minV, maxV] = d3.extent(records, r => r.value);
      const span = maxV - minV;
      const pad = span === 0 ? Math.max(1, Math.abs(maxV) * 0.08) : span * 0.12;
      const x = d3.scaleLinear()
        .domain([Math.max(0, minV - pad), maxV + pad])
        .nice()
        .range([0, innerW]);
      const ticks = x.ticks(6).filter(Number.isInteger);   // split counts are whole numbers

      const group = svg.append("g").attr("transform", `translate(${margin.left},0)`);

      // Faint vertical grid, then the axis
      group.append("g")
        .attr("transform", `translate(0,${axisY})`)
        .call(d3.axisBottom(x).tickValues(ticks).tickSize(-innerH).tickFormat(""))
        .call(a => a.select(".domain").remove())
        .call(a => a.selectAll("line").attr("stroke-opacity", 0.15));

      group.append("g")
        .attr("transform", `translate(0,${axisY})`)
        .call(d3.axisBottom(x).tickValues(ticks).tickFormat(d3.format("d")))
        .attr("font-size", 13);

      // Whisker and caps
      group.append("line")
        .attr("x1", x(box.whiskerMin)).attr("x2", x(box.whiskerMax))
        .attr("y1", centerY).attr("y2", centerY)
        .attr("stroke", FG).attr("stroke-width", 2);

      [box.whiskerMin, box.whiskerMax].forEach(v => {
        group.append("line")
          .attr("x1", x(v)).attr("x2", x(v))
          .attr("y1", centerY - boxHeight * 0.35).attr("y2", centerY + boxHeight * 0.35)
          .attr("stroke", FG).attr("stroke-width", 2);
      });

      // IQR box and median. When q1 = q3 (most tracks have 0 splits) the box would have no width,
      // so it is drawn at least minBoxW wide, centered on its value.
      const minBoxW = 8;
      const boxW = Math.max(minBoxW, x(box.q3) - x(box.q1));
      const boxX = (x(box.q1) + x(box.q3)) / 2 - boxW / 2;
      group.append("rect")
        .attr("x", boxX).attr("y", centerY - boxHeight / 2)
        .attr("width", boxW).attr("height", boxHeight)
        .attr("fill", FG).attr("stroke", FG);

      group.append("line")
        .attr("x1", x(box.median)).attr("x2", x(box.median))
        .attr("y1", centerY - boxHeight / 2).attr("y2", centerY + boxHeight / 2)
        .attr("stroke", BG).attr("stroke-width", 2);

      // Mean: hollow circle, so it shows on the box and on the empty background
      group.append("circle")
        .attr("cx", x(box.mean)).attr("cy", centerY).attr("r", 5)
        .attr("fill", BG).attr("stroke", FG).attr("stroke-width", 2);

      // Optional (SHOW_SPLIT_DOTS): every track outside the box as a dot on the whisker, colored like the track
      // on the map. Tracks with the same value are spread out (7 rows, then a few pixels sideways).
      const seen = new Map();
      const dots = !SHOW_SPLIT_DOTS ? [] : box.beyond.map(r => {
        const n = seen.get(r.value) || 0;
        seen.set(r.value, n + 1);
        const col = Math.floor(n / 7);
        const side = col === 0 ? 0 : (col % 2 ? 1 : -1) * Math.ceil(col / 2) * 6;
        return { ...r, dx: side, dy: ((n % 7) - 3) * 10 };
      });

      group.selectAll("circle.split-dot").data(dots, d => d.key).join("circle")
        .attr("class", "split-dot")
        .attr("cx", d => x(d.value) + d.dx).attr("cy", d => centerY + d.dy)
        .attr("r", d => d.key === selectedKey ? dotRadius + 2 : dotRadius)
        .attr("fill", d => d.color).attr("stroke", FG)
        .attr("stroke-width", d => d.key === selectedKey ? 3 : 1)
        .style("cursor", "pointer")
        .on("click", (e, d) => onSelect(d.key))
        .on("mouseenter", (e, d) => {
          tipOpen = true;
          tip.style("opacity", 1).html(`${d.type} · track ${d.id}<br>Splits so far: ${d.value}`);
        })
        .on("mousemove", e => tip.style("left", e.clientX + 12 + "px").style("top", e.clientY + 12 + "px"))
        .on("mouseleave", () => { tipOpen = false; tip.style("opacity", 0); });

      svg.append("text")
        .attr("x", width - margin.right).attr("y", 16)
        .attr("text-anchor", "end")
        .attr("fill", FG).attr("fill-opacity", 0.7).attr("font-size", 12)
        .text(`${box.beyond.length} outside box · n=${records.length}`);

      // The five-number summary and mean, so a collapsed box (e.g. Q1 = Q3 = 0) can be read off directly
      const fmt = d3.format(".2~f");
      svg.append("text")
        .attr("x", width / 2).attr("y", height - 10)
        .attr("text-anchor", "middle")
        .attr("fill", FG).attr("fill-opacity", 0.8).attr("font-size", 12)
        .text(`min ${fmt(box.whiskerMin)} · Q1 ${fmt(box.q1)} · median ${fmt(box.median)} · Q3 ${fmt(box.q3)} · max ${fmt(box.whiskerMax)} · mean ${fmt(box.mean)}`);
    },
  };
}

function frameLabelTo(step) { return step.to; }

// Show a message on the page (creating #error if the HTML doesn't have one) and in the console.
function showError(msg) {
  console.error(msg);
  let box = d3.select("#error");
  if (box.empty()) box = d3.select("body").insert("div", ":first-child").attr("id", "error");
  box.text(msg);
}

// Load every CSV. One failing file doesn't stop the others; it just gets reported.
Promise.allSettled(CELL_TYPES.map(t =>
  d3.csv(DATA_DIR + t.file, parseRow).then(rows => ({ ...t, rows }))
)).then(results => {
  const loaded = [];
  const errs = [];
  results.forEach((r, i) => {
    const file = CELL_TYPES[i].file;
    if (r.status === "rejected") errs.push(`${file} (${r.reason.message})`);
    else if (!r.value.rows.length) errs.push(`${file} (no rows)`);
    else loaded.push(r.value);
  });
  if (errs.length) {
    showError(`Could not load: ${errs.join(", ")}. ` +
      `Serve this folder over http (python3 -m http.server); opening the .html file directly won't work.`);
  }
  if (!loaded.length) return;

  // Optional: if the CSVs don't share a time axis, start each one at its own frame 0.
  // frame_t_plus_1 is shifted by the same amount so stepInto still finds each move.
  if (ALIGN_START_FRAMES) {
    loaded.forEach(t => {
      const f0 = d3.min(t.rows, d => d.frame);
      t.rows.forEach(d => {
        d.frame -= f0;
        if (Number.isFinite(d.frameNext)) d.frameNext -= f0;
      });
    });
  }

  try { init(loaded); }
  catch (err) { showError(`Error while drawing: ${err.message} (see the browser console)`); throw err; }
});

function init(loaded) {
  if (d3.select("#field").empty()) showError('The page has no <svg id="field"></svg>, so the map can\'t be drawn.');

  // ---- Model: cell types -> tracks, points sorted by frame ----
  // Keys are "type|id" because the same track id can appear in more than one CSV.
  const types = loaded.map(t => {
    const byTrack = d3.group(t.rows, d => d.track);
    const ids = Array.from(byTrack.keys()).sort((a, b) => a - b);
    const n = ids.length;
    const used = new Set();
    const idx = d3.range(n).map(i => { let k = (i * 7) % n; while (used.has(k)) k = (k + 1) % n; used.add(k); return k; });
    const tracks = ids.map((id, i) => ({
      key: `${t.name}|${id}`,
      id,
      type: t.name,
      pts: byTrack.get(id).sort((a, b) => a.frame - b.frame),
      color: t.palette(0.4 + 0.55 * (n > 1 ? idx[i] / (n - 1) : 1)),
    }));
    return { name: t.name, symbol: t.symbol, base: t.palette(0.75), tracks, frames: d3.extent(t.rows, d => d.frame) };
  });
  console.table(types.map(t => ({
    type: t.name, tracks: t.tracks.length, firstFrame: t.frames[0], lastFrame: t.frames[1],
  })));
  const tracks = types.flatMap(t => t.tracks);
  // Running split count for each point: cumSplits[i] = splits in pts[0..i] (used by the splits chart)
  tracks.forEach(t => { let run = 0; t.cumSplits = t.pts.map(p => (run += p.isDivision ? 1 : 0)); });
  const trackByKey = new Map(tracks.map(t => [t.key, t]));
  const typeSymbol = new Map(types.map(t => [t.name, t.symbol]));
  const allRows = loaded.flatMap(t => t.rows);
  const [fMin, fMax] = d3.extent(allRows, d => d.frame);

  const state = {
    frame: fMin,
    enabled: new Set(tracks.map(t => t.key)),
    trails: d3.select("#trailToggle").empty() || d3.select("#trailToggle").property("checked"),
    hover: null,
    selected: null,   // track key ("type|id"), or null = None
  };
  let timer = null;

  // ---- Scales / SVG (fit to all cell types together) ----
  const W = 1000, pad = { l: 46, r: 16, t: 14, b: 34 };
  const xExt = d3.extent(allRows, d => d.x), yExt = d3.extent(allRows, d => d.y);
  const m = 30;
  const xDom = [Math.floor(xExt[0] - m), Math.ceil(xExt[1] + m)];
  const yDom = [Math.floor(yExt[0] - m), Math.ceil(yExt[1] + m)];
  const innerW = W - pad.l - pad.r;
  const innerH = innerW * (yDom[1] - yDom[0]) / (xDom[1] - xDom[0]);
  const H = innerH + pad.t + pad.b;
  const x = d3.scaleLinear(xDom, [0, innerW]);
  const y = d3.scaleLinear(yDom, [0, innerH]);   // y grows downward, like image coordinates

  const svg = d3.select("#field").attr("viewBox", `0 0 ${W} ${H}`);
  const g = svg.append("g").attr("transform", `translate(${pad.l},${pad.t})`);
  const grid = g.append("g").attr("class", "grid");
  grid.selectAll("line.v").data(x.ticks(10)).join("line")
    .attr("x1", d => x(d)).attr("x2", d => x(d)).attr("y1", 0).attr("y2", innerH);
  grid.selectAll("line.h").data(y.ticks(6)).join("line")
    .attr("y1", d => y(d)).attr("y2", d => y(d)).attr("x1", 0).attr("x2", innerW);
  g.append("g").attr("class", "axis").attr("transform", `translate(0,${innerH})`).call(d3.axisBottom(x).ticks(10));
  g.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6));
  const trailLayer = g.append("g");
  const cellLayer = g.append("g");
  const tip = d3.select("#tip");
  const line = d3.line().x(d => x(d.x)).y(d => y(d.y));

  // ---- Side charts (skipped if their containers aren't in the page) ----
  // Show the side column while the charts are created so the box plot can measure its real size.
  // It is hidden again at the end of init (selectTrack(null) below).
  d3.select("#layout").classed("has-selection", true);
  const boxPlot = d3.select("#box-chart").empty() ? null : createBoxPlot(tracks);
  const polar = d3.select("#direction-chart").empty() ? null : createDirectionChart();

  // The displacement box plot and the polar chart only appear while a track is selected.
  // This toggles the "has-selection" class on #layout; the page's CSS uses it to switch between one
  // full-width column (nothing selected) and the map with the side charts on the right (track selected).
  const layoutEl = d3.select("#layout");
  function showSideCharts(on) {
    layoutEl.classed("has-selection", on);
    if (boxPlot) boxPlot.setVisible(on);
    if (polar) polar.setVisible(on);
  }

  // Splits chart: wide, under the map. It goes in <div id="splits-chart"> if the page has one;
  // otherwise a div is added right after the map (#field).
  let splitsHost = d3.select("#splits-chart");
  if (splitsHost.empty() && !d3.select("#field").empty()) {
    const div = d3.create("div").attr("id", "splits-chart").style("margin-top", "12px").node();
    d3.select("#field").node().after(div);
    splitsHost = d3.select(div);
  }
  // Clicking a dot selects that track everywhere (like clicking its cell on the map); clicking the selected one again goes back to None.
  // A track that was switched off in the toggle list is switched back on so it shows up on the map.
  const splitsChart = splitsHost.empty() ? null : createSplitsChart(splitsHost, key => {
    if (state.selected !== key) state.enabled.add(key);
    selectTrack(state.selected === key ? null : key, false);
  });

  // ---- Track select: "None" first, then every track grouped by cell type ----
  const select = d3.select("#track-select");
  select.html("");
  select.append("option").attr("value", "").text("None (show all tracks)");
  select.selectAll("optgroup").data(types).join("optgroup")
    .attr("label", t => t.name)
    .selectAll("option").data(t => t.tracks).join("option")
    .attr("value", d => d.key)
    .text(d => `${d.id}  (frames ${d.pts[0].frame}–${d.pts[d.pts.length - 1].frame})`);
  select.on("change", e => selectTrack(e.target.value === "" ? null : e.target.value, true));

  // key = null means None. fromMenu: jump to the track's first frame.
  // Clicking a cell on the map only changes the selection.
  function selectTrack(key, fromMenu) {
    const t = key === null ? null : trackByKey.get(key);
    if (key !== null && !t) return;
    state.selected = key;
    select.property("value", key === null ? "" : key);
    showSideCharts(t !== null);
    if (boxPlot) boxPlot.update(t);
    if (polar) polar.update(t);
    if (t && fromMenu) setFrame(t.pts[0].frame); else render();
  }

  // ---- Toggle list: one group per cell type, each holding its track entries ----
  const groups = d3.select("#trackList").selectAll("details.group").data(types).join("details")
    .attr("class", "group").attr("open", true);

  const head = groups.append("summary");
  head.append("input").attr("type", "checkbox").attr("class", "typeCb")
    .on("click", e => e.stopPropagation())
    .on("change", (e, t) => {
      t.tracks.forEach(k => e.target.checked ? state.enabled.add(k.key) : state.enabled.delete(k.key));
      render();
    });
  head.append("svg").attr("class", "typesw").attr("width", 14).attr("height", 14)
    .append("path").attr("transform", "translate(7,7)").attr("fill", t => t.base)
    .attr("d", t => d3.symbol(t.symbol, 90)());
  head.append("span").text(t => t.name);
  head.append("span").attr("class", "count").text(t => `${t.tracks.length} tracks · f${t.frames[0]}–${t.frames[1]}`);

  const items = groups.append("div").attr("class", "tracks")
    .selectAll("div.track").data(t => t.tracks).join("div").attr("class", "track")
    .on("mouseenter", (e, d) => setHover(d.key))
    .on("mouseleave", () => setHover(null))
    .on("click", (e, d) => {
      state.enabled.has(d.key) ? state.enabled.delete(d.key) : state.enabled.add(d.key);
      render();
    });
  items.append("input").attr("type", "checkbox").attr("class", "trackCb")
    .on("click", e => e.stopPropagation())
    .on("change", (e, d) => { e.target.checked ? state.enabled.add(d.key) : state.enabled.delete(d.key); render(); });
  items.append("span").attr("class", "sw").style("background", d => d.color);
  items.append("span").attr("class", "name").text(d => "Track " + d.id);
  items.append("span").attr("class", "meta").text(d => `f${d.pts[0].frame}–${d.pts[d.pts.length - 1].frame}`);

  d3.select("#allOn").on("click", () => { tracks.forEach(t => state.enabled.add(t.key)); render(); });
  d3.select("#allOff").on("click", () => { state.enabled.clear(); render(); });
  d3.select("#trailToggle").on("change", e => { state.trails = e.target.checked; render(); });

  // ---- Slider / play ----
  const slider = d3.select("#slider").attr("min", fMin).attr("max", fMax).property("value", fMin)
    .on("input", e => { state.frame = +e.target.value; render(); });
  const playBtn = d3.select("#play").text("▶ Play").on("click", () => {
    if (timer) return stop();
    if (state.frame >= fMax) setFrame(fMin);
    playBtn.text("⏸ Pause");
    timer = d3.interval(() => state.frame >= fMax ? stop() : setFrame(state.frame + 1), FRAME_MS);
  });
  function stop() { if (timer) timer.stop(); timer = null; playBtn.text("▶ Play"); }
  function setFrame(f) { state.frame = f; slider.property("value", f); render(); }
  function setHover(key) { state.hover = key; render(); }

  // ---- Render ----
  function render() {
    const f = state.frame;
    d3.select("#frameLabel").text(`Frame ${f} / ${fMax}`);

    // Trail = last TRAIL_LEN frames, cut at big jumps; tracks with no cell at this frame are skipped
    const visible = tracks.filter(t => state.enabled.has(t.key)).map(t => {
      const lo = frameBisect.left(t.pts, f - TRAIL_LEN);
      const hi = frameBisect.right(t.pts, f);
      const pts = lastSegment(t.pts.slice(lo, hi));
      const last = pts[pts.length - 1];
      return { t, pts, current: last && last.frame === f ? last : null };
    }).filter(v => v.current);

    // Hover wins; otherwise fade everything except the selected track (nothing fades when None is selected)
    const focus = state.hover ?? (DIM_UNSELECTED ? state.selected : null);
    const dim = key => focus !== null && focus !== key;

    trailLayer.selectAll("g.trail").data(state.trails ? visible : [], v => v.t.key).join(
      enter => {
        const s = enter.append("g").attr("class", "trail");
        s.append("path").attr("fill", "none").attr("stroke-width", 2).attr("stroke-linejoin", "round");
        return s;
      }
    ).each(function (v) {
      const gt = d3.select(this);
      gt.select("path").attr("d", line(v.pts))
        .attr("stroke", v.t.color).attr("stroke-opacity", dim(v.t.key) ? 0.12 : 0.75);
      gt.selectAll("circle").data(v.pts.filter(p => p.frame < f), p => p.frame).join("circle")
        .attr("cx", p => x(p.x)).attr("cy", p => y(p.y)).attr("r", 2.5)
        .attr("fill", v.t.color).attr("fill-opacity", dim(v.t.key) ? 0.12 : 0.85);
    });

    cellLayer.selectAll("g.cell").data(visible, v => v.t.key).join(
      enter => {
        const s = enter.append("g").attr("class", "cell");
        s.append("path").attr("class", "mark").attr("stroke-width", 1.5);
        s.append("text").attr("class", "cell-label").attr("dy", -14).attr("text-anchor", "middle");
        return s;
      }
    ).attr("transform", v => `translate(${x(v.current.x)},${y(v.current.y)})`)
      .attr("opacity", v => dim(v.t.key) ? 0.25 : 1)
      // click a cell to select its track; click the selected one again to go back to None
      .on("click", (e, v) => selectTrack(state.selected === v.t.key ? null : v.t.key, false))
      .on("mouseenter", (e, v) => {
        setHover(v.t.key);
        tip.style("opacity", 1).html(`${v.t.type} · track ${v.t.id} · cell ${v.current.cellId}<br>(${v.current.x.toFixed(1)}, ${v.current.y.toFixed(1)})`);
      })
      .on("mousemove", e => tip.style("left", e.clientX + 12 + "px").style("top", e.clientY + 12 + "px"))
      .on("mouseleave", () => { tip.style("opacity", 0); setHover(null); })
      .each(function (v) {
        const s = d3.select(this);
        s.select(".mark").attr("d", d3.symbol(typeSymbol.get(v.t.type), 150)())
          .attr("fill", v.t.color).attr("stroke", "var(--fg)");
        s.select(".cell-label").attr("fill", v.t.color).text(v.t.id);
      });

    // List state
    const present = new Set(visible.map(v => v.t.key));
    items.classed("hl", d => d.key === state.hover)
      .classed("sel", d => d.key === state.selected)
      .classed("absent", d => !present.has(d.key))
      .style("opacity", d => state.enabled.has(d.key) ? 1 : 0.5);
    items.select(".trackCb").property("checked", d => state.enabled.has(d.key));
    head.select(".typeCb").each(function (t) {
      const on = t.tracks.filter(k => state.enabled.has(k.key)).length;
      this.checked = on === t.tracks.length;
      this.indeterminate = on > 0 && on < t.tracks.length;
    });

    // Side charts: the polar chart draws the step into this frame, the box plot marks its distance
    const sel = state.selected === null ? null : trackByKey.get(state.selected);
    const step = sel ? stepInto(sel, f) : null;
    if (polar) polar.show(step);
    if (boxPlot) boxPlot.mark(step);

    // Splits chart: every track that has started by frame f, with its splits so far
    if (splitsChart) {
      const counts = [];
      tracks.forEach(t => {
        const n = frameBisect.right(t.pts, f);   // number of points at or before frame f
        if (n > 0) counts.push({ key: t.key, id: t.id, type: t.type, color: t.color, value: t.cumSplits[n - 1] });
      });
      splitsChart.show(counts, state.selected);
    }
  }

  selectTrack(null, true);   // start on None; pick a track from the menu or click a cell
}
