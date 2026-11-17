# Google Maps Platform / Places — Terms Checklist

> Template to fill in after reading the current Google Maps Platform Terms of Service,
> Service Specific Terms and Places API policies. Record links and the date checked.

- **Date checked:** _TODO_
- **Sources (URLs):** _TODO_

## 1. Caching & storage

- Which Places fields may be stored permanently (e.g. `place_id`)? _TODO_
- Which fields may be cached temporarily, and for how long (e.g. lat/lng)? _TODO_
- Which fields must never be cached (names, addresses, ratings, reviews, photos)? _TODO_
- How must we refresh/expire cached data? _TODO_
- Impact on our MongoDB schema (what we store vs. fetch live): _TODO_

## 2. Attribution requirements

- Must Google data be displayed on a Google map, or is it allowed elsewhere? _TODO_
- Required "Google" logo / attribution text — where and how? _TODO_
- Third-party attributions (e.g. review authors, photo authors)? _TODO_
- Attribution rules in the Telegram bot (text-only, no map)? _TODO_

## 3. Personal vs. public use

- Is personal / non-commercial use treated differently? _TODO_
- What changes if the site and bot become public? _TODO_
- Billing, free-tier limits and quotas: _TODO_
- API key restrictions (server key vs. browser key — HTTP referrer / IP limits): _TODO_

## 4. Open questions

- _TODO_
