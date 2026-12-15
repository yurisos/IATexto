---
label: "Time series"
kicker: "Step 08 · Results"
keywords: "time series dates categorical mode labels grouping automatic calendar unit intervals of equal duration intervals with the same number of documents date format automatic day first month first DD/MM MM/DD documents without date tooltip per point tooltip per period associated vocabulary chips χ² period"
---

Shows the frequency of each topic over time. The axis uses the variable marked as **temporal** in [Step 01](../01-banco-de-dados.md).

## Dates or numbers

The series uses the variable marked as **temporal** in [Step 01](../01-banco-de-dados.md). With the **Ordinal (numbers in ascending order)** format, the values are read as numbers, such as years or data collection waves, and the series follows the numerical order. In the other formats, the values are read as dates.

The **Automatic** format distinguishes `DD/MM/YYYY` from `MM/DD/YYYY` by reading the column in both orders and adopting the one that recognizes more values. In a tie, as with ISO dates or a column in which every day is less than or equal to 12, the month-first order prevails. The format selector, in the series settings, sets an explicit format.

## Grouping

- **Automatic** (default): groups by calendar unit, chosen by the interval covered by the dates. Up to 2 months, the grouping is by day, up to 1 year, by week, up to 5 years, by month, up to 20 years, by quarter and, beyond that, by year. Each period starts and ends at a calendar boundary, such as the whole month or the week from Monday to Sunday.
- **Intervals of equal duration**: divides the covered period into *n* intervals of equal duration (from 1 to 200), with boundaries that do not match the calendar. The value 0 creates one point per distinct date. Intervals without documents do not appear.
- **Intervals with the same number of documents**: divides the documents into *n* intervals with similar numbers of documents (from 1 to 200). Where dates are sparse, the interval covers a long period, and where they are frequent, a short one. The points are evenly spaced on the axis, and each one is labeled with the first and last date it contains. Documents with the same date always stay in the same interval, so the series may have fewer intervals than requested, which is indicated above the chart.

A document without a recognizable date is excluded only from the series and remains in its topic and in the other tabs. When documents are excluded from the series, the project Log receives a warning with the count. The proportion next to each topic in the legend refers to the whole corpus and, for this reason, can be greater than the sum of the curve, while the relative frequencies use the total of each period.

## Tooltip

The tooltip of a point shows the period (the date interval or the label), the topic, the number of documents of the topic in the period, the proportion they represent in the period and in the topic over the series, the change relative to the previous period and the **overrepresented** and **underrepresented** terms in the period within the topic, with the significance mark.

The test is the 2×2 χ² of the topic vocabulary, which compares the documents of the topic in the period with the documents of the topic outside it. Documents of the topic without a date or without a value are counted as outside the period. The whole vocabulary of the topic is tested, with the app's χ² floors. The term must be in at least 3 documents of the topic and, to be considered overrepresented, in at least 2 documents of the period, while the underrepresented one has no floor in the period. Only significant results (p < 0.05) are displayed. A topic entirely concentrated in one period has no basis for comparison, so the tooltip shows no terms.

The **Tooltip per point** and **Tooltip per period** buttons, to the right of the title, switch to a tooltip that gathers all topics of the period under the cursor, from largest to smallest. In the tooltip per period, each topic also shows the change in proportion relative to the previous period, in percentage points (`20.1% (+2.2)`).

## Click

Clicking a point opens the documents of the topic in that period in the topic documents panel, with the same order by score, the same marks and the same color by agreement. In the tooltip per period, the click opens the documents of the line closest to the cursor.

To the left of **Highlight**, the **Associated vocabulary · N** button indicates how many terms stand out in the period and shows or hides, below it, a strip with these terms, from highest to lowest χ², in the topic color. The stronger the color, the greater the significance (p < 0.05, 0.01 and 0.001). The strip takes up one line, and the `+N` at the end indicates how many terms did not fit and expands the strip to three lines with internal scrolling, while "less" goes back to one line.

The tooltip of each term shows the asterisks and the n/N ratio, that is, how many of the documents of the topic with the term are in the period, next to the value expected with no association. Clicking a term filters the documents by it, and it appears in the text with the searched-term highlight. In the results package, there is only the tooltip.
