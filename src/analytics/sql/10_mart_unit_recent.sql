-- Grain: one row per unit sold in the last 24 months.
-- Static unit attributes plus the latest sale and a comparable-based reference
-- price. The reference price is the median net-ft price of comparable sales in
-- the last 24 months, multiplied by the unit's net area. Comps are chosen at
-- the most specific level with at least five sales:
--   estate x bedroom x area band -> estate x band -> district x bedroom x band
--   -> district x band -> subregion x band.
-- When no level has a comp, the reference is NULL rather than guessed.
DROP TABLE IF EXISTS mart_unit_recent;

CREATE TABLE mart_unit_recent AS
WITH data_through AS (
    SELECT date(max(tx_date)) AS as_of_date
    FROM transactions
),
comps AS (
    SELECT
        e.estate_id,
        e.district_id,
        e.subregion_id,
        u.bedroom,
        CASE
            WHEN u.net_area < 400 THEN 'lt400'
            WHEN u.net_area < 700 THEN '400_699'
            WHEN u.net_area < 1000 THEN '700_999'
            ELSE '1000plus'
        END AS area_band,
        t.net_ft_price,
        date(t.tx_date) AS tx_date
    FROM transactions t
    JOIN units u ON t.unit_id = u.unit_id
    JOIN buildings b ON u.building_id = b.building_id
    JOIN estates e ON b.estate_id = e.estate_id
    CROSS JOIN data_through dt
    WHERE date(t.tx_date) >= date(dt.as_of_date, '-24 months')
      AND date(t.tx_date) <= dt.as_of_date
      AND t.net_ft_price > 0
      AND u.net_area > 0
),
grouped AS (
    SELECT
        estate_id,
        district_id,
        subregion_id,
        bedroom,
        area_band,
        CASE
            WHEN rn IN ((cnt + 1) / 2, (cnt + 2) / 2) THEN net_ft_price
        END AS middle_price,
        tx_date
    FROM (
        SELECT
            *,
            row_number() OVER (
                PARTITION BY estate_id, bedroom, area_band
                ORDER BY net_ft_price
            ) AS rn,
            count(*) OVER (
                PARTITION BY estate_id, bedroom, area_band
            ) AS cnt
        FROM comps
        WHERE bedroom IS NOT NULL
    )
),
g1 AS (
    SELECT
        estate_id, bedroom, area_band,
        count(*) AS comp_count,
        avg(middle_price) AS median_net_ft,
        min(tx_date) AS comp_from,
        max(tx_date) AS comp_to
    FROM grouped
    GROUP BY estate_id, bedroom, area_band
),
g2 AS (
    SELECT
        estate_id, area_band,
        max(cnt) AS comp_count,
        avg(net_ft_price) AS median_net_ft,
        max(window_from) AS comp_from,
        max(window_to) AS comp_to
    FROM (
        SELECT
            estate_id, area_band, net_ft_price, tx_date,
            row_number() OVER (
                PARTITION BY estate_id, area_band ORDER BY net_ft_price
            ) AS rn,
            count(*) OVER (PARTITION BY estate_id, area_band) AS cnt,
            min(tx_date) OVER (
                PARTITION BY estate_id, area_band
            ) AS window_from,
            max(tx_date) OVER (
                PARTITION BY estate_id, area_band
            ) AS window_to
        FROM comps
    )
    WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)
    GROUP BY estate_id, area_band
),
g3 AS (
    SELECT
        district_id, bedroom, area_band,
        max(cnt) AS comp_count,
        avg(net_ft_price) AS median_net_ft,
        max(window_from) AS comp_from,
        max(window_to) AS comp_to
    FROM (
        SELECT
            district_id, bedroom, area_band, net_ft_price, tx_date,
            row_number() OVER (
                PARTITION BY district_id, bedroom, area_band
                ORDER BY net_ft_price
            ) AS rn,
            count(*) OVER (
                PARTITION BY district_id, bedroom, area_band
            ) AS cnt,
            min(tx_date) OVER (
                PARTITION BY district_id, bedroom, area_band
            ) AS window_from,
            max(tx_date) OVER (
                PARTITION BY district_id, bedroom, area_band
            ) AS window_to
        FROM comps
        WHERE bedroom IS NOT NULL
    )
    WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)
    GROUP BY district_id, bedroom, area_band
),
g4 AS (
    SELECT
        district_id, area_band,
        max(cnt) AS comp_count,
        avg(net_ft_price) AS median_net_ft,
        max(window_from) AS comp_from,
        max(window_to) AS comp_to
    FROM (
        SELECT
            district_id, area_band, net_ft_price, tx_date,
            row_number() OVER (
                PARTITION BY district_id, area_band ORDER BY net_ft_price
            ) AS rn,
            count(*) OVER (PARTITION BY district_id, area_band) AS cnt,
            min(tx_date) OVER (
                PARTITION BY district_id, area_band
            ) AS window_from,
            max(tx_date) OVER (
                PARTITION BY district_id, area_band
            ) AS window_to
        FROM comps
    )
    WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)
    GROUP BY district_id, area_band
),
g5 AS (
    SELECT
        subregion_id, area_band,
        max(cnt) AS comp_count,
        avg(net_ft_price) AS median_net_ft,
        max(window_from) AS comp_from,
        max(window_to) AS comp_to
    FROM (
        SELECT
            subregion_id, area_band, net_ft_price, tx_date,
            row_number() OVER (
                PARTITION BY subregion_id, area_band ORDER BY net_ft_price
            ) AS rn,
            count(*) OVER (PARTITION BY subregion_id, area_band) AS cnt,
            min(tx_date) OVER (
                PARTITION BY subregion_id, area_band
            ) AS window_from,
            max(tx_date) OVER (
                PARTITION BY subregion_id, area_band
            ) AS window_to
        FROM comps
    )
    WHERE rn IN ((cnt + 1) / 2, (cnt + 2) / 2)
    GROUP BY subregion_id, area_band
),
targets AS (
    SELECT
        u.unit_id,
        e.estate_id,
        e.estate_name_en,
        e.district_id,
        d.district_name_en,
        e.subregion_id,
        u.net_area,
        u.bedroom,
        CASE
            WHEN u.net_area IS NULL THEN NULL
            WHEN u.net_area < 400 THEN 'lt400'
            WHEN u.net_area < 700 THEN '400_699'
            WHEN u.net_area < 1000 THEN '700_999'
            ELSE '1000plus'
        END AS area_band,
        date(t.tx_date) AS tx_date,
        t.price,
        t.net_ft_price,
        count(*) OVER (PARTITION BY u.unit_id) AS sale_count_24m,
        row_number() OVER (
            PARTITION BY u.unit_id ORDER BY date(t.tx_date) DESC, t.rowid DESC
        ) AS rn
    FROM transactions t
    JOIN units u ON t.unit_id = u.unit_id
    JOIN buildings b ON u.building_id = b.building_id
    JOIN estates e ON b.estate_id = e.estate_id
    JOIN districts d ON e.district_id = d.district_id
    CROSS JOIN data_through dt
    WHERE date(t.tx_date) >= date(dt.as_of_date, '-24 months')
      AND date(t.tx_date) <= dt.as_of_date
),
matched AS (
    SELECT
        t.*,
        CASE
            WHEN g1.comp_count >= 5 THEN 'estate_bedroom_band'
            WHEN g2.comp_count >= 5 THEN 'estate_band'
            WHEN g3.comp_count >= 5 THEN 'district_bedroom_band'
            WHEN g4.comp_count >= 5 THEN 'district_band'
            WHEN g5.comp_count >= 1 THEN 'subregion_band'
        END AS reference_basis,
        CASE
            WHEN g1.comp_count >= 5 THEN g1.comp_count
            WHEN g2.comp_count >= 5 THEN g2.comp_count
            WHEN g3.comp_count >= 5 THEN g3.comp_count
            WHEN g4.comp_count >= 5 THEN g4.comp_count
            WHEN g5.comp_count >= 1 THEN g5.comp_count
        END AS comp_count,
        CASE
            WHEN g1.comp_count >= 5 THEN g1.median_net_ft
            WHEN g2.comp_count >= 5 THEN g2.median_net_ft
            WHEN g3.comp_count >= 5 THEN g3.median_net_ft
            WHEN g4.comp_count >= 5 THEN g4.median_net_ft
            WHEN g5.comp_count >= 1 THEN g5.median_net_ft
        END AS median_net_ft,
        CASE
            WHEN g1.comp_count >= 5 THEN g1.comp_from
            WHEN g2.comp_count >= 5 THEN g2.comp_from
            WHEN g3.comp_count >= 5 THEN g3.comp_from
            WHEN g4.comp_count >= 5 THEN g4.comp_from
            WHEN g5.comp_count >= 1 THEN g5.comp_from
        END AS comp_from,
        CASE
            WHEN g1.comp_count >= 5 THEN g1.comp_to
            WHEN g2.comp_count >= 5 THEN g2.comp_to
            WHEN g3.comp_count >= 5 THEN g3.comp_to
            WHEN g4.comp_count >= 5 THEN g4.comp_to
            WHEN g5.comp_count >= 1 THEN g5.comp_to
        END AS comp_to
    FROM targets t
    LEFT JOIN g1
        ON t.estate_id = g1.estate_id
        AND t.bedroom = g1.bedroom
        AND t.area_band = g1.area_band
    LEFT JOIN g2 ON t.estate_id = g2.estate_id AND t.area_band = g2.area_band
    LEFT JOIN g3
        ON t.district_id = g3.district_id
        AND t.bedroom = g3.bedroom
        AND t.area_band = g3.area_band
    LEFT JOIN g4 ON t.district_id = g4.district_id AND t.area_band = g4.area_band
    LEFT JOIN g5 ON t.subregion_id = g5.subregion_id AND t.area_band = g5.area_band
    WHERE t.rn = 1
)
SELECT
    unit_id,
    estate_id,
    estate_name_en,
    district_id,
    district_name_en,
    net_area,
    bedroom,
    tx_date AS last_tx_date,
    price AS last_price,
    net_ft_price AS last_net_ft_price,
    sale_count_24m,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN round(median_net_ft * net_area)
    END AS reference_price,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN median_net_ft
    END AS reference_net_ft_price,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN reference_basis
    END AS reference_basis,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN comp_count
    END AS comp_count,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN comp_from
    END AS comp_from,
    CASE
        WHEN median_net_ft IS NOT NULL AND net_area > 0
        THEN comp_to
    END AS comp_to
FROM matched
ORDER BY last_tx_date DESC, estate_id;
