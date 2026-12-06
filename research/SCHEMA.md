# School details schema (one JSON file per school: research/<id>.json)

Purpose: help a Chinese international student (undergraduate, applying fall 2027) decide between US universities.
All facts must come from a source you actually opened. Unknown or unverifiable -> `null` (never guess).
Text fields come in pairs: `_zh` (Simplified Chinese, natural, concise) and `_en` (English). Keep each text ≤ 120 Chinese characters / ≤ 160 English characters.
Prefer official sources: the school's own sites, its latest Common Data Set (CDS 2024-25 or 2025-26), Annual Security / Clery report, airport websites, NOAA / official climate normals, DHS STEM Designated Degree Program list (CIP codes).
`sources` arrays hold full URLs. Dates ISO `YYYY-MM-DD`. Money in USD per academic year.

```jsonc
{
  "id": "rochester",                 // must match the site id exactly
  "updated": "2026-12-03",

  "pros": [ { "area": "academics", "zh": "...", "en": "..." } ],   // 3–6 strongest reasons to choose it
  "cons": [ { "area": "location",  "zh": "...", "en": "..." } ],   // 2–5 real drawbacks, be candid
  // area is one of: location | campus | living | cost | academics | outcomes | money

  "location": {
    "safety_zh": "...", "safety_en": "...",           // campus + surrounding area, night travel; cite ASR/Clery or city data, no sensational claims
    "safety_sources": ["..."],
    "jan_avg_low_f": 18, "jul_avg_high_f": 82,        // nearest official station 1991–2020 normals
    "climate_sources": ["..."],
    "airport": { "code": "ROC", "name": "Frederick Douglass Greater Rochester Intl", "drive_minutes": 15 },
    "china_flights": {                                // nonstop flights to mainland China / Hong Kong
      "nonstop_airport": "JFK",                       // nearest airport WITH nonstop service to mainland China or HK, or null
      "drive_minutes_to_it": 360,                     // from campus, typical driving time; null if none
      "routes": ["JFK–PEK (Air China)", "JFK–PVG (China Eastern)"],  // current scheduled routes as of late 2026
      "sources": ["..."]
    },
    "internship_hub": { "metro": "New York", "drive_minutes": 360 },  // nearest of: SF Bay Area, Seattle, Los Angeles, New York, Boston, Chicago, Austin, Washington DC, Atlanta
    "hub_note_zh": "...", "hub_note_en": "..."
  },

  "campus": {
    "student_faculty_ratio": 9,                       // CDS I-2
    "pct_classes_under_20": 0.68,                     // CDS I-3 undergrad class sections 2–19 / total (0–1)
    "cds_year": "2025-26", "cds_source": "...",
    "housing_guarantee_years": 4,                     // years of on-campus housing guaranteed for first-years who enroll (0–4)
    "first_year_live_on_required": true,
    "housing_zh": "...", "housing_en": "...", "housing_sources": ["..."],
    "intl_pct": 0.29,                                 // share of undergrads who are international (0–1)
    "china_undergrads": 650,                          // number of undergrads from mainland China if published, else null
    "intl_sources": ["..."],
    "mental_health_zh": "...", "mental_health_en": "...",   // counseling access, wait times / same-day, free sessions, 24/7 line
    "mental_health_sources": ["..."],
    "intl_support_zh": "...", "intl_support_en": "...",     // international student office, orientation, writing/English support
    "vibe_zh": "...", "vibe_en": "..."                // large vs small, whether a quiet/introverted student gets attention and mentoring
  },

  "living": {
    "car_needed": "no",                               // "no" | "helpful" | "yes"
    "transit_zh": "...", "transit_en": "...",         // campus shuttles, city transit, safe night rides
    "night_safe_ride": true,
    "asian_grocery_zh": "...", "asian_grocery_en": "...",   // nearest H Mart / 99 Ranch / Asian market + how to get there
    "health_insurance_usd": 3200,                     // mandatory student health plan annual cost
    "health_zh": "...", "health_en": "...",           // student health center quality/convenience
    "living_sources": ["..."]
  },

  "cost": {
    "coa_total_usd": 92000,                           // official total cost of attendance for the year (tuition+fees+housing+food+other)
    "coa_year": "2026-27",
    "summer_housing_zh": "...", "summer_housing_en": "...",  // can intl students stay on campus in summer, approx cost
    "cost_zh": "...", "cost_en": "...",               // how the local cost of living compares (NYC/Boston/SF high vs Midwest/South)
    "cost_sources": ["..."]
  },

  "academics": {
    "majors": {
      // keys: cs, stats_ds, cogsci, psych, comm, econ  (computer science; statistics or data science; cognitive science;
      //        psychology; communication; economics)
      "cogsci": {
        "offered": true,
        "name": "Brain and Cognitive Sciences (BS)",
        "stem_opt": true,                             // degree's CIP code is on the DHS STEM list -> 3-year OPT; false -> 1 year; null unknown
        "entry": "open",                              // "open" (declare freely) | "gpa-gate" (prereqs + min GPA) | "competitive" (capped / application) | "direct-admit" (must be admitted into it at application)
        "zh": "...", "en": "..."                      // strength, notable features, BS vs BA STEM nuance
      }
    },
    "undeclared_ok": true,                            // can students enter undecided
    "declare_by_zh": "大二结束前", "declare_by_en": "End of sophomore year",
    "switch_zh": "...", "switch_en": "...",           // how hard is switching majors / schools within the university
    "large_intro_classes_zh": "...", "large_intro_classes_en": "...",
    "academics_sources": ["..."]
  },

  "outcomes": {
    "has_coop": false,                                // formal co-op program built into degree
    "internship_zh": "...", "internship_en": "...",   // co-op / internship support, where students intern
    "top_employers": ["Google", "..."],               // from the school's own first-destination / outcomes report
    "median_salary_usd": null,                        // from first-destination report if published
    "accelerated_masters": true,                      // BS/MS or 4+1 options exist
    "grad_school_zh": "...", "grad_school_en": "...",
    "outcomes_sources": ["..."]
  },

  "money": {
    "merit_for_intl": "yes",                          // "none" | "limited" | "yes"
    "merit_zh": "...", "merit_en": "...",             // typical amounts, automatic vs competitive, renewable for 4 years?
    "need_aid_for_intl": "need-aware",                // "none" | "need-aware" | "need-blind" | "limited"
    "ed_zh": "...", "ed_en": "...",                   // which rounds are binding (ED/ED2), what that means for comparing aid offers
    "money_sources": ["..."]
  }
}
```

Rules
- Output must be valid JSON (no comments) and written to research/<id>.json, UTF-8.
- Every non-null fact should be traceable to a URL in the nearest `*_sources`/`source` field.
- Use the 6 major keys always; if a school doesn't offer one, `{ "offered": false, "name": null, "stem_opt": null, "entry": null, "zh": "...", "en": "..." }`.
- Be honest and balanced; this is for a real decision. No marketing language.
