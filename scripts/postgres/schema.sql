-- The sample_airbnb listings as relational tables.
-- Each embedded object or array in MongoDB becomes its own table:
--   host        -> hosts (+ host_verifications)
--   amenities[] -> amenities + listing_amenities
--   reviews[]   -> reviews (+ reviewers)
-- Load with scripts/postgres/load.sh. Running this file drops and recreates every data table
-- (the app's own tables, like users and bookmarks, live in migrations.sql and are kept).

DROP TABLE IF EXISTS reviews, reviewers, listing_amenities, amenities, listings,
  host_verifications, hosts CASCADE;

CREATE TABLE hosts (
  host_id                   bigint PRIMARY KEY,
  host_name                 text,
  host_url                  text,
  host_location             text,
  host_about                text,
  host_neighbourhood        text,
  host_response_time        text,           -- e.g. 'within an hour'; NULL when never measured
  host_response_rate        smallint CHECK (host_response_rate BETWEEN 0 AND 100),
  host_is_superhost         boolean NOT NULL,
  host_has_profile_pic      boolean NOT NULL,
  host_identity_verified    boolean NOT NULL,
  host_listings_count       integer,
  host_total_listings_count integer,
  host_thumbnail_url        text,
  host_picture_url          text
);

CREATE TABLE host_verifications (
  host_id      bigint NOT NULL REFERENCES hosts,
  verification text   NOT NULL,           -- e.g. 'email', 'phone', 'government_id'
  PRIMARY KEY (host_id, verification)
);

CREATE TABLE listings (
  listing_id            bigint PRIMARY KEY,
  host_id               bigint NOT NULL REFERENCES hosts,
  listing_url           text NOT NULL,
  name                  text NOT NULL,
  summary               text,
  space                 text,
  description           text,
  neighborhood_overview text,
  notes                 text,
  transit               text,
  access                text,
  interaction           text,
  house_rules           text,
  property_type         text NOT NULL,
  room_type             text NOT NULL,
  bed_type              text NOT NULL,
  cancellation_policy   text NOT NULL,
  accommodates          smallint NOT NULL,
  bedrooms              smallint,
  beds                  smallint,
  bathrooms             numeric(3,1),
  minimum_nights        integer NOT NULL,
  maximum_nights        integer NOT NULL,
  -- Money is in the listing's local currency (USD in the US, EUR in Porto, ...). There is no currency column in the source.
  price                 numeric(10,2) NOT NULL,
  weekly_price          numeric(10,2),
  monthly_price         numeric(10,2),
  security_deposit      numeric(10,2),
  cleaning_fee          numeric(10,2),
  extra_people          numeric(10,2) NOT NULL,
  guests_included       smallint NOT NULL,
  picture_url           text,
  -- address
  street                text,
  suburb                text,
  government_area       text,
  market                text,
  country               text NOT NULL,
  country_code          char(2) NOT NULL,
  longitude             double precision NOT NULL,
  latitude              double precision NOT NULL,
  is_location_exact     boolean NOT NULL,
  -- availability: open nights in the next N days, as of last_scraped
  availability_30       smallint NOT NULL,
  availability_60       smallint NOT NULL,
  availability_90       smallint NOT NULL,
  availability_365      smallint NOT NULL,
  -- review scores: rating is 0-100, the others 0-10; NULL for listings with no scored reviews
  number_of_reviews     integer NOT NULL,
  reviews_per_month     numeric(5,2),
  review_scores_rating        smallint,
  review_scores_accuracy      smallint,
  review_scores_cleanliness   smallint,
  review_scores_checkin       smallint,
  review_scores_communication smallint,
  review_scores_location      smallint,
  review_scores_value         smallint,
  first_review          date,
  last_review           date,
  last_scraped          date NOT NULL,
  calendar_last_scraped date NOT NULL
);

CREATE TABLE amenities (
  amenity_id serial PRIMARY KEY,
  name       text NOT NULL UNIQUE
);

CREATE TABLE listing_amenities (
  listing_id bigint  NOT NULL REFERENCES listings,
  amenity_id integer NOT NULL REFERENCES amenities,
  PRIMARY KEY (listing_id, amenity_id)
);

CREATE TABLE reviewers (
  reviewer_id   bigint PRIMARY KEY,
  reviewer_name text                      -- the most recent name this reviewer used
);

CREATE TABLE reviews (
  review_id   bigint PRIMARY KEY,
  listing_id  bigint NOT NULL REFERENCES listings,
  reviewer_id bigint NOT NULL REFERENCES reviewers,
  review_date date   NOT NULL,
  comments    text
);

-- Indexes for the joins and filters the app is likely to use (primary keys are indexed already).
CREATE INDEX listings_host_id_idx           ON listings (host_id);
CREATE INDEX listings_market_idx            ON listings (market);
CREATE INDEX listing_amenities_amenity_listing_idx ON listing_amenities (amenity_id, listing_id);
CREATE INDEX listings_country_capacity_idx         ON listings (country, accommodates, beds);
CREATE INDEX reviews_listing_id_idx         ON reviews (listing_id);
CREATE INDEX reviews_reviewer_id_idx        ON reviews (reviewer_id);
