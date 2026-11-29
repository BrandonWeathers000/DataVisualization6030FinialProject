d3.csv("ReleventDatasets/GT_FLD_102.csv", d => ({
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

    // Available tracks
    const trackIds = [...new Set(data.map(d => d.track_id))]
        .sort((a, b) => a - b);

    // Track selector
    let selectedTrack = trackIds[0];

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
        info.html(`
            Information:
            <ul>
                <li>Frame: ${d.frame_t} → ${d.frame_t_plus_1}</li>
                <li>Direction: ${d.direction}</li>
                <li>Angle: ${d.angle.toFixed(2)}</li>
                <li>Distance: ${d.displacement.toFixed(2)}</li>
                <li>Track ID: ${d.track_id}</li>
                <li>Cell ID: ${d.cell_id}</li>
            </ul>
        `);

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
