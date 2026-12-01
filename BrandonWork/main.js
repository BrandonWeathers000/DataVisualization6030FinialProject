/// Box plot ///
function createBoxPlot(data) {
    /// Per-track statistics ///
    const grouped = d3.group(data, d => d.track_id);

    const statistics = Array.from(grouped, ([track_id, rows]) => {
        const values = rows
            .map(d => d.displacement)
            .filter(Number.isFinite)
            .sort(d3.ascending);

        if (values.length === 0) return null; // skip tracks with no usable data

        const q1 = d3.quantileSorted(values, 0.25);
        const median = d3.quantileSorted(values, 0.50);
        const q3 = d3.quantileSorted(values, 0.75);
        const iqr = q3 - q1;
        const lowerBound = q1 - 1.5 * iqr;
        const upperBound = q3 + 1.5 * iqr;

        return {
            track_id,
            values,
            q1,
            median,
            q3,
            mean: d3.mean(values),
            min: d3.min(values),
            max: d3.max(values),
            lowerWhisker: d3.min(values.filter(v => v >= lowerBound)),
            upperWhisker: d3.max(values.filter(v => v <= upperBound)),
            outliers: values.filter(v => v < lowerBound || v > upperBound),
            observations: rows.length,
            firstFrame: d3.min(rows, d => d.frame_t),
            lastFrame: d3.max(rows, d => d.frame_t),
            divisions: rows.filter(d => d.is_division).length
        };
    }).filter(d => d !== null);

    const statsByTrack = new Map(statistics.map(s => [s.track_id, s]));

    /// Chart setup (done once) ///
    const container = d3.select("#box-chart");
    const { width, height } = container.node().getBoundingClientRect();
    const margin = { top: 30, right: 30, bottom: 60, left: 80 };

    const svg = container
        .append("svg")
        .attr("width", width)
        .attr("height", height);

    const xAxisG = svg.append("g")
        .attr("transform", `translate(0,${height - margin.bottom})`);

    const yAxisG = svg.append("g")
        .attr("transform", `translate(${margin.left},0)`);

    const boxG = svg.append("g");
    const info = d3.select(container.node().parentNode)
        .insert("div", "#box-chart")
        .style("margin", "12px 0");

    /// Draw one track ///
    function drawBox(stat) {
        const label = String();

        // y scale fits the selected track's largest value
        const y = d3.scaleLinear()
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

        const g = boxG.append("g")
            .attr("transform", `translate(${x(label) + x.bandwidth() / 2},0)`);

        // Whisker line
        g.append("line")
            .attr("y1", y(stat.lowerWhisker))
            .attr("y2", y(stat.upperWhisker))
            .attr("stroke", "white")
            .attr("stroke-width", 2);

        // Whisker caps
        [stat.lowerWhisker, stat.upperWhisker].forEach(v => {
            g.append("line")
                .attr("x1", -boxWidth / 8)
                .attr("x2", boxWidth / 8)
                .attr("y1", y(v))
                .attr("y2", y(v))
                .attr("stroke", "white")
                .attr("stroke-width", 2);
        });

        // Box
        g.append("rect")
            .attr("x", -boxWidth / 2)
            .attr("width", boxWidth)
            .attr("y", y(stat.q3))
            .attr("height", y(stat.q1) - y(stat.q3))
            .attr("fill", "white")
            .attr("stroke", "white")

        // Median
        g.append("line")
            .attr("x1", -boxWidth / 2)
            .attr("x2", boxWidth / 2)
            .attr("y1", y(stat.median))
            .attr("y2", y(stat.median))
            .attr("stroke", "black")
            .attr("stroke-width", 2);

        // Mean
        g.append("circle")
            .attr("cy", y(stat.mean))
            .attr("r", 5)
            .attr("fill", "black");

        // Outliers
        g.selectAll(".outlier")
            .data(stat.outliers)
            .join("circle")
            .attr("class", "outlier")
            .attr("cy", v => y(v))
            .attr("r", 3)
            .attr("fill", "none")
            .attr("stroke", "white")
            .attr("stroke-width", 2);

        svg.selectAll(".tick text").style("font-size", "18px");
        updateInfo(stat);
    }

    function updateInfo(stat) {
        info.html(`
            <table>
                <tr>
                    <td style="text-align: center;" colspan="2">
                        <b>Information</b>
                    </td>
                </tr>

                <tr>
                    <td>
                        Uper whisker
                    </td>

                    <td>
                        ${stat.upperWhisker.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        3rd quartile
                    </td>

                    <td>
                        ${stat.q3.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        Median
                    </td>

                    <td>
                        ${stat.median.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        Mean
                    </td>

                    <td>
                        ${stat.mean.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        1st quartile
                    </td>

                    <td>
                        ${stat.q1.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        Lower whisker
                    </td>

                    <td>
                        ${stat.lowerWhisker.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        Outliers
                    </td>

                    <td>
                        ${stat.outliers.length
                            ? stat.outliers.map(v => v.toFixed(2)).join(", ")
                            : "None"}
                    </td>
                </tr>
            </table>
        `);
    }

    return {
        update(trackId) {
            const stat = statsByTrack.get(trackId);
            if (stat) drawBox(stat);
        }
    };
}

/// Polar direction chart ///
function createDirectionChart(data) {
    // Chart dimensions
    const width = 500;
    const height = 500;
    const centerX = width / 2;
    const centerY = height / 2;
    const maxRadius = 150;

    // Container
    const container = d3.select("#direction-chart")
        .style("display", "flex")
        .style("flex-direction", "column")
        .style("align-items", "center")
        .style("gap", "10px");

    // Controls (play button, slider, info panel)
    const controls = container.append("div")
        .style("margin-bottom", "15px");

    // SVG
    const svg = container.append("svg")
        .attr("viewBox", `0 0 ${width} ${height}`)
        .attr("width", "100%");

    // Compass directions
    const compassDirections = [
        "N", "NNE", "NE", "ENE",
        "E", "ESE", "SE", "SSE",
        "S", "SSW", "SW", "WSW",
        "W", "WNW", "NW", "NNW"
    ];

    const scale = d3.scaleLinear()
        .domain([0, 1])
        .range([0, maxRadius]);

    function updateRings() {
        svg.selectAll(".distance-ring").remove();
        svg.selectAll(".distance-label").remove();

        [0.2, 0.4, 0.6, 0.8, 1].forEach(p => {
            const radius = maxRadius * p;
            const distance = scale.invert(radius);

            // Ring
            svg.append("circle")
                .attr("class", "distance-ring")
                .attr("cx", centerX)
                .attr("cy", centerY)
                .attr("r", radius)
                .attr("fill", "none")
                .attr("stroke", "currentColor")
                .attr("stroke-opacity", 0.25);

            // Label
            svg.append("text")
                .attr("class", "distance-label")
                .attr("x", centerX + 5)
                .attr("y", centerY - radius)
                .attr("fill", "white")
                .attr("font-size", "11px")
                .attr("text-anchor", "start")
                .attr("dy", "-3px")
                .text(distance.toFixed(2));
        });
    }

    // Draw compass labels
    compassDirections.forEach((direction, i) => {
        const angle = i * Math.PI / 8;

        const x = centerX + (maxRadius + 25) * Math.sin(angle);
        const y = centerY - (maxRadius + 25) * Math.cos(angle);

        svg.append("text")
            .attr("x", x)
            .attr("y", y)
            .attr("text-anchor", "middle")
            .attr("dominant-baseline", "middle")
            .text(direction)
            .attr("fill", "white");
    });

    // Arrow marker
    const defs = svg.append("defs");

    defs.append("marker")
        .attr("id", "arrow")
        .attr("viewBox", "0 0 10 10")
        .attr("refX", 9)
        .attr("refY", 5)
        .attr("markerWidth", 6)
        .attr("markerHeight", 6)
        .attr("orient", "auto")
        .append("path")
        .attr("d", "M 0 2 L 10 5 L 0 8 z")
        .attr("fill", "white");

    // Movement arrow
    function drawMovement(d) {
        const angle = d.angle * Math.PI / 180;
        const radius = scale(d.displacement);

        const x = centerX + radius * Math.cos(angle);
        const y = centerY - radius * Math.sin(angle);

        // Remove previous movement
        svg.selectAll(".movement").remove();

        // Draw arrow
        svg.append("line")
            .attr("class", "movement")
            .attr("x1", centerX)
            .attr("y1", centerY)
            .attr("x2", x)
            .attr("y2", y)
            .attr("stroke", "white")
            .attr("stroke-width", 3)
            .attr("marker-end", "url(#arrow)");

        // Center point
        svg.append("circle")
            .attr("class", "movement")
            .attr("cx", centerX)
            .attr("cy", centerY)
            .attr("r", 4)
            .attr("fill", "white");
    }

    // Current track and its observations
    let selectedTrack = null;
    let frames = [];
    let currentIndex = 0;

    // Update chart
    function render() {
        if (!frames.length) {
            info.text("No observations available.");
            drawMovement({
                angle: 0,
                displacement: 0
            });
            return;
        }

        const d = frames[currentIndex];

        // Update cell information
        info.html(`
            <table>
                <tr>
                    <td style="text-align: center;"colspan=2>
                        <b>Information</b>
                    </td>
                </tr>

                <tr>
                    <td>
                        Frame:
                    </td>

                    <td>
                        ${d.frame_t} → ${d.frame_t_plus_1}
                    </td>
                </tr>

                <tr>
                    <td>
                        Direction:
                    </td>

                    <td>
                        ${d.direction}
                    </td>
                </tr>

                <tr>
                    <td>
                        Angle:
                    </td>

                    <td>
                        ${d.angle.toFixed(2)}°
                    </td>
                </tr>

                <tr>
                    <td>
                        Distance:
                    </td>

                    <td>
                        ${d.displacement.toFixed(2)}
                    </td>
                </tr>

                <tr>
                    <td>
                        Cell ID:
                    </td>

                    <td>
                        ${d.cell_id}
                    </td>
                </tr>
            </table>
        `);

        // console.log(${d.angle.tofixed(2)});

        // Update slider
        slider.property("value", currentIndex);

        // Update playback button
        playButton.property("disabled", frames.length <= 1);

        // Draw selected movement
        drawMovement(d);
    }

    function updateFrames() {
        stopPlayback();

        frames = data
            .filter(d => d.track_id === selectedTrack && Number.isFinite(d.displacement))
            .sort((a, b) => a.frame_t - b.frame_t);

        currentIndex = 0;

        // Calculate maximum displacement for selected track
        const maxDisplacement = d3.max(frames, d => d.displacement) || 1;

        // Update radial scale
        scale.domain([0, maxDisplacement]);

        // Update distance rings
        updateRings();

        slider
            .attr("max", frames.length - 1)
            .property("value", currentIndex)
            .property("disabled", frames.length <= 1);

        render();
    }

    // Playback state
    let playbackTimer = null;
    const frameDelay = 150; // milliseconds between frames

    // Stop playback
    function stopPlayback() {
        clearInterval(playbackTimer);
        playbackTimer = null;
        playButton.text("Play");
    }

    // Play button
    const playButton = controls.append("button")
        .text("Play")
        .on("click", () => {
            if (!frames.length || frames.length <= 1) return;

            if (playbackTimer) {
                stopPlayback();
                return;
            }

            if (currentIndex >= frames.length - 1) {
                currentIndex = 0;
                render();
            }

            playButton.text("Pause");

            playbackTimer = setInterval(() => {
                currentIndex++;

                render();

                if (currentIndex >= frames.length - 1) {
                    stopPlayback();
                }
            }, frameDelay);
        });

    // Frame slider
    const slider = controls.append("input")
        .attr("type", "range")
        .attr("min", 0)
        .attr("style", "margin: 0 12px; vertical-align: middle;")
        .on("input", function() {
            stopPlayback();
            currentIndex = +this.value;
            render();
        });

    // Frame information
    const info = controls.append("div")
        .style("margin", "12px 0");

    return {
        update(trackId) {
            selectedTrack = trackId;
            updateFrames();
        }
    };
}

/// Draw vislizations ///
d3.csv("ReleventDatasets/GT_FLD_102.csv", d => ({
    frame_t: +d.frame_t,
    frame_t_plus_1: +d.frame_t_plus_1,
    cell_id: +d.cell_id,
    track_id: +d.track_id,
    target_spot_id: +d.target_spot_id,
    // An empty cell must become NaN (not 0) so it can be filtered out.
    displacement: d.DISPLACEMENT === "" ? NaN : +d.DISPLACEMENT,
    angle: +d.ANGLE_DEG,
    direction: d.DIRECTION_NAME,
    lifecycle: d.cell_lifecycle,
    is_division: d.IS_DIVISION === "True"
})).then(data => {
    // Only offer tracks that have at least one usable displacement value.
    const trackIds = [...new Set(
        data.filter(d => Number.isFinite(d.displacement)).map(d => d.track_id)
    )].sort(d3.ascending);

    if (trackIds.length === 0) {
        console.error("No valid tracks found.");
        return;
    }

    // The one shared dropdown
    const dropdown = d3.select("#track-select");

    dropdown.selectAll("option")
        .data(trackIds)
        .join("option")
        .attr("value", d => d)
        .text(d => d);

    // Both charts are built once; each returns an update(trackId) function.
    const boxPlot = createBoxPlot(data);
    const directionChart = createDirectionChart(data);

    function selectTrack(trackId) {
        boxPlot.update(trackId);
        directionChart.update(trackId);
    }

    dropdown.on("change", function () {
        selectTrack(+this.value);
    });

    dropdown.property("value", trackIds[0]);
    selectTrack(trackIds[0]);
});
