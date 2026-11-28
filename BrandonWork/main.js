// Box and whisker plots
d3.csv("summary.csv", d => ({
    cell_line: d.cell_line,
    fld: d.fld,
    all_cells: +d.all_cells
})).then(data => {
    // Part 1
    const grouped = d3.group(data, d => d.cell_line);

    const statistics = Array.from(grouped, ([cell_line, rows]) => {
        const values = rows.map(d => d.all_cells).sort(d3.ascending);

        const q1 = d3.quantile(values, 0.25);
        const mean = d3.mean(values);
        const median = d3.quantile(values, 0.50);
        const q3 = d3.quantile(values, 0.75);

        const iqr = q3 - q1;

        // Bounds
        const lowerBound = q1 - 1.5 * iqr;
        const upperBound = q3 + 1.5 * iqr;
        const lowerWhisker = d3.min(values.filter(v => v >= lowerBound));
        const upperWhisker = d3.max(values.filter(v => v <= upperBound));

        return {
            cell_line,
            values,
            q1,
            mean,
            median,
            q3,
            lowerWhisker,
            upperWhisker
        };
    });

    console.log(statistics);

    // Part 2
    const container = d3.select("#box-chart");
    const { width, height } = container.node().getBoundingClientRect();

    const margin = { top: 30, right: 30, bottom: 60, left: 80 };

    const svg = d3.select("#box-chart")
        .append("svg")
        .attr("width", width)
        .attr("height", height);

    const x = d3.scaleBand()
        .domain(statistics.map(d => d.cell_line))
        .range([margin.left, width - margin.right])
        .padding(0.4);

    const y = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.all_cells) * 1.1])
        .range([height - margin.bottom, margin.top]);

    // Axes
    svg.append("g")
        .attr("transform", `translate(0,${height - margin.bottom})`)
        .call(d3.axisBottom(x));

    svg.append("g")
        .attr("transform", `translate(${margin.left},0)`)
        .call(d3.axisLeft(y));

    // Part 3
    const boxes = svg.selectAll(".box")
    .data(statistics)
    .join("g")
    .attr("class", "box")
    .attr("transform", d => `translate(${x(d.cell_line) + x.bandwidth()/2},0)`);

    // Whiskers
    boxes.append("line")
        .attr("y1", d => y(d.lowerWhisker))
        .attr("y2", d => y(d.upperWhisker))
        .attr("stroke", "white");

    // Upper whisker cap
    boxes.append("line")
        .attr("x1", -x.bandwidth() / 8)
        .attr("x2", x.bandwidth() / 8)
        .attr("y1", d => y(d.upperWhisker))
        .attr("y2", d => y(d.upperWhisker))
        .attr("stroke", "white")
        .attr("stroke-width", 2);

    // Box
    boxes.append("rect")
        .attr("x", -x.bandwidth()/2)
        .attr("width", x.bandwidth())
        .attr("y", d => y(d.q3))
        .attr("height", d => y(d.q1) - y(d.q3))
        .attr("fill", "white")
        .attr("stroke", "white");

    // Median
    boxes.append("line")
        .attr("x1", -x.bandwidth()/2)
        .attr("x2", x.bandwidth()/2)
        .attr("y1", d => y(d.median))
        .attr("y2", d => y(d.median))
        .attr("stroke", "black")
        .attr("stroke-width", 2);

    // Mean
    boxes.append("circle")
        .attr("cx", 0)
        .attr("cy", d => y(d.mean))
        .attr("r", 5)
        .attr("fill", "black")
        .attr("stroke", "black")
        .attr("stroke-width", 1);

    // Lower whisker cap
    boxes.append("line")
        .attr("x1", -x.bandwidth() / 8)
        .attr("x2", x.bandwidth() / 8)
        .attr("y1", d => y(d.lowerWhisker))
        .attr("y2", d => y(d.lowerWhisker))
        .attr("stroke", "white")
        .attr("stroke-width", 2);

    svg.selectAll(".tick text")
        .style("font-size", "18px");
});

// Direction and distance tracker
d3.csv("GT_FLD_102.csv", d => ({
    frame_t: +d.frame_t,
    frame_t_plus_1: +d.frame_t_plus_1,
    cell_id: +d.cell_id,
    track_id: +d.track_id,
    target_spot_id: +d.target_spot_id,
    displacement: +d.DISPLACEMENT,
    angle: +d.ANGLE_DEG,
    direction: d.DIRECTION_NAME
})).then(data => {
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

    // Controls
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

    // Distance scale
    const scale = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.displacement)])
        .range([0, maxRadius]);

    // Draw distance rings
    [0.25, 0.5, 0.75, 1].forEach(p => {
        svg.append("circle")
            .attr("cx", centerX)
            .attr("cy", centerY)
            .attr("r", maxRadius * p)
            .attr("fill", "none")
            .attr("stroke", "currentColor")
            .attr("stroke-opacity", 0.25);
    });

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
        .attr("d", "M 0 0 L 10 5 L 0 10 z")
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
            .attr("stroke-width", 2)
            .attr("marker-end", "url(#arrow)");

        // Center point
        svg.append("circle")
            .attr("class", "movement")
            .attr("cx", centerX)
            .attr("cy", centerY)
            .attr("r", 4)
            .attr("fill", "white");
    }

    // Available tracks
    const trackIds = [...new Set(data.map(d => d.track_id))]
        .sort((a, b) => a - b);

    // Track selector
    let selectedTrack = trackIds.includes(1592)
        ? 1592
        : trackIds[0];

    // Create dropdown
    const trackSelect = controls.append("select")
        .on("change", function() {
            selectedTrack = +this.value;
            updateFrames();
        });

    // Populate dropdown
    trackSelect.selectAll("option")
        .data(trackIds)
        .join("option")
        .attr("value", d => d)
        .text(d => d);

    // Set initial selection
    trackSelect.property("value", selectedTrack);

    // Current track observations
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
        info.html(
            `Information:<br>` + 
            `- Frame: ${d.frame_t} → ${d.frame_t_plus_1}<br>` +
            `- Direction: ${d.direction}<br>` +
            `- Angle: ${d.angle.toFixed(2)}°<br>` +
            `- Distance: ${d.displacement.toFixed(2)}<br>` +
            `- Track ID: ${d.track_id}<br>` +
            `- Cell ID: ${d.cell_id}<br>`
        );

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
            .filter(d => d.track_id === selectedTrack)
            .sort((a, b) => a.frame_t - b.frame_t);

        currentIndex = 0;

        slider
            .attr("max", frames.length - 1)
            .property("value", currentIndex)
            .property("disabled", frames.length <= 1);

        render();
    }
    
    // Playback state
    let playbackTimer = null;
    const frameDelay = 100; // milliseconds between frames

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


    // Initialize
    updateFrames();

});
