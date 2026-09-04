# Sales & Product Performance Dashboard

## Project Overview
An interactive, multi-page Power BI dashboard analyzing sales and product performance across categories, sub-categories, regions, and customer segments. The dashboard tracks core business KPIs and gives stakeholders a filterable view of sales trends, profitability, and top-performing products.

## Dataset
- Dataset file: `Superstore_Dataset.csv`, included in this repository.
- Fields used in the report: Category (Technology, Furniture, Office Supplies), Sub-Category (Phones, Copiers, Chairs, Bookcases, Storage, Appliances, Machines, Tables, Accessories, Binders, Furnishings, Art, Paper, Supplies, Envelopes, Fasteners, Labels), Customer Segment (Consumer, Corporate, Home Office), Region (Central, South, North, Oceania, Southeast Asia, North Asia, EMEA, Africa, Central Asia, West, East, Caribbean, Canada), Country/Region, City, Order Year (2011-2014), and Product Name.

## Tools & Technologies
- Power BI
- DAX measures
- Interactive slicers (City)
- Custom page navigation buttons

## Project Workflow
1. Data Modeling
2. DAX Measure Creation
3. Dashboard & Chart Design
4. Interactive Page Navigation

## Analysis & Visualization
The report has two navigable pages, sharing the same top-level KPI cards: Total Sales (13M), Total Profit (1.47M), Total Orders (25K).

Sales page:
- Sales Trend (monthly)
- Total Invoice by Country/Region (map)
- Sales by Segment (donut)
- Sales and Profit by Year (2011-2014)
- Sales by Region (bar)
- Sales by Category (bar)

Products page:
- Sales by Sub-Category (bar)
- Sales by Category (pie)
- Monthly Sales by Category - Furniture vs. Technology (area chart)
- Top 10 Products by Sales (bar)

A City slicer is available on both pages to filter the report by location.

## Key Insights
- The Consumer segment drives just over half of total sales (51.48%, ~7M), ahead of Corporate (30.25%, ~4M) and Home Office (18.27%, ~2M).
- Central is the top-performing region by sales (~3M), more than double the next-highest region (South, ~2M).
- Total sales and profit trend downward from 2014 to 2011 across the years shown.
- Technology is the leading product category by sales, followed closely by Furniture and Office Supplies.
- Phones and Copiers are the top-selling sub-categories; smart phones (Apple, Cisco, Motorola, Nokia) and executive leather armchairs dominate the Top 10 Products list.
- Technology sales consistently outpace Furniture sales across most months, with both categories peaking around August-October.

## Project Structure
```text
Power BI Projects/
├── README.md
├── Product Performance.png
├── Sales & Product Performance.pbix
├── Sales Performance.png
└── Superstore_Dataset.csv
```

## How to Use
1. Open `Sales & Product Performance.pbix` in Power BI Desktop (the data source, `Superstore_Dataset.csv`, is in the same folder).
2. Use the Sales / Products navigation buttons to switch between report pages.
3. Use the City slicer to filter the visuals by location.

## Project Objective
Demonstrates the ability to build a multi-page, DAX-driven Power BI dashboard with KPI cards, custom navigation, and cross-filterable visuals covering sales trends, profitability, product performance, and regional analysis.

## Author
**Adham Ashraf**
