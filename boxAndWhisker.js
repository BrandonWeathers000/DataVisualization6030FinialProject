d3.csv("ReleventDatasets/GT_FLD_102.csv", d => ({
    frame: +d.frame_t,
    cell_id: +d.cell_id,
    track_id: +d.track_id,
    displacement: d.DISPLACEMENT === "" ? NaN : +d.DISPLACEMENT,
    angle: +d.ANGLE_DEG,
    lifecycle: d.cell_lifecycle,
    is_division: d.IS_DIVISION === "True"
})).then(data => {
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
            firstFrame: d3.min(rows, d => d.frame),
            lastFrame: d3.max(rows, d => d.frame),
            divisions: rows.filter(d => d.is_division).length
        };
    }).filter(d => d !== null);

    if (statistics.length === 0) {
        console.error("No valid tracks found.");
        return;
    }

    statistics.sort((a, b) => a.track_id - b.track_id);

    /// Dropdown ///
    const dropdown = d3.select("#track-select");
    dropdown.selectAll("option")
        .data(statistics)
        .join("option")
        .attr("value", d => d.track_id)
        .text(d => d.track_id);
    dropdown.property("value", statistics[0].track_id);

    /// Chart setup (done once) ///
    const container = d3.select("#box-chart");
    const { width, height } = container.node().getBoundingClientRect();
    const margin = { top: 30, right: 30, bottom: 60, left: 80 };

    const svg = d3.select("#box-chart")
        .append("svg")
        .attr("width", width)
        .attr("height", height);

    // Fixed y scale across all tracks so boxes are comparable when you switch.
    // For a zoomed-in view per track, build this inside drawBox using stat.max instead.
    // const y = d3.scaleLinear()
    //     .domain([0, d3.max(statistics, d => d.max) * 1.1])
    //     .range([height - margin.bottom, margin.top]);

    const xAxisG = svg.append("g")
        .attr("transform", `translate(0,${height - margin.bottom})`);

    const yAxisG = svg.append("g")
        .attr("transform", `translate(${margin.left},0)`);

    const boxG = svg.append("g");

    /// Draw one track ///
    function drawBox(stat) {
        const label = String(stat.track_id);

        const y = d3.scaleLinear()
            .domain([0, (stat.max || 1) * 1.1])
            .range([height - margin.bottom, margin.top])
            .nice();

        yAxisG.call(d3.axisLeft(y));

        const x = d3.scaleBand()
            .domain([label])
            .range([margin.left, width - margin.right])
            .padding(0.4);

        xAxisG.call(d3.axisBottom(x));

        // ...rest of drawBox unchanged

        const boxWidth = Math.min(x.bandwidth(), 120);

        boxG.selectAll("*").remove();

        const g = boxG.append("g")
            .attr("transform", `translate(${x(label) + x.bandwidth() / 2},0)`);

        // Whisker line
        g.append("line")
            .attr("y1", y(stat.lowerWhisker))
            .attr("y2", y(stat.upperWhisker))
            .attr("stroke", "white");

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
            .attr("stroke", "white");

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
            .attr("stroke", "white");

        svg.selectAll(".tick text").style("font-size", "18px");
    }

    dropdown.on("change", function () {
        const id = +this.value;
        drawBox(statistics.find(d => d.track_id === id));
    });

    drawBox(statistics[0]);
});
