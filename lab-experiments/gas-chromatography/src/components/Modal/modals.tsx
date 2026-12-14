import type { Component } from "solid-js";

export const DirectionsText: Component = () => {
    return <>
    <p>
        This digital experiment simulates a gas chromatograph (GC) with a flame ionization detector (FID)
        and a thermal conductivity detector (TCD). Samples contain acetic acid, ethanol, ethyl acetate,
        water and an inert internal standard. Acetic acid and ethanol react to form ethyl acetate and water
        in the presence of a sulfuric acid catalyst, so the sample's composition depends on how long it is
        allowed to react before it is injected.
    </p>
    <ol>
        <li>
            In the sample settings, choose the initial concentrations of acetic acid, ethanol, ethyl acetate
            and the inert standard. Set the reaction time, the target injection volume and the GC oven temperature.
        </li>
        <li>
            Press "prepare sample." A new result appears below with an empty chromatogram. Press "reset" to
            discard the sample before it is injected.
        </li>
        <li>
            Click the "START RUN" button on the front of the GC to inject the sample. The FID and TCD signals are
            plotted against time as the run progresses. Use the run speed slider to speed up data collection,
            or press "stop" to end a run early. A run ends on its own after 20 minutes of run time.
        </li>
        <li>
            Once a sample has been injected, a new sample can be prepared. Each run is kept in the results list,
            where it can be renamed, expanded or collapsed.
        </li>
    </ol>
    <p>
        To measure peak areas, choose "Integrate" above the chart and drag across a peak. The area above a
        straight baseline between the edges of the selected range is listed in the table below the chart for
        both detectors, along with the time of each peak's maximum. Click a shaded range to remove it, and
        click a peak's name to rename it. "Box zoom" lets you drag a box to zoom in on part of the chart.
        Press "Copy table" to copy the results into spreadsheet software.
    </p>
    <p>
        The FID does not respond to water, so water appears only in the TCD signal. The volume actually injected
        differs slightly from the target volume, as it does with a real syringe. Comparing each peak's area to
        that of the internal standard corrects for this variation.
    </p>
    <p>
        Scroll the mouse wheel over the GC to zoom, and click and drag to pan the view.
    </p>
</>;
}

export const AboutText: Component = () => {
    return <p>
        This digital experiment was created in the Department of Chemical and Biological Engineering at University of Colorado Boulder
        for <a href="https://learncheme.com">LearnChemE.com</a> by Drew Smith under the direction of Professor John L. Falconer.
        It was prepared with financial support from the National Science Foundation (DUE 2336987 and 2336988) and is based on laboratory
        gas chromatographs.
        Address any questions or comments to LearnChemE@gmail.com.
    </p>
}
