-- =====================================================================
-- CendurOFF – PŘEHLED struktury databáze (vygenerováno, needitovat ručně)
--
-- Zdroj pravdy jsou migrace ve složce migrations/ – tenhle soubor je jen čitelný přehled,
-- jak databáze vypadá po všech migracích. Nespouští se.
-- Stav: po migraci 008_race_always_timed.sql (web v5.337).
--
-- Po přidání nové migrace ho přegeneruj (potřebuje pg_dump a prázdnou databázi):
--   DATABASE_URL=postgres://…/prazdna npm run migrate
--   pg_dump --schema-only --no-owner --no-privileges "postgres://…/prazdna" > db/schema.sql
-- (a vrať tuhle hlavičku nahoru)
-- =====================================================================

--
-- PostgreSQL database dump
--


-- Dumped from database version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: app_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_settings (
    key text NOT NULL,
    value jsonb NOT NULL,
    updated_by integer,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id integer NOT NULL,
    user_id integer,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: chat_messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.chat_messages_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: chat_messages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.chat_messages_id_seq OWNED BY public.chat_messages.id;


--
-- Name: client_errors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_errors (
    id integer NOT NULL,
    user_id integer,
    page text,
    message text NOT NULL,
    stack text,
    ua text,
    app_version text,
    web_version text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: client_errors_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.client_errors_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: client_errors_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.client_errors_id_seq OWNED BY public.client_errors.id;


--
-- Name: dm_clears; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_clears (
    user_id integer NOT NULL,
    peer_id integer NOT NULL,
    cleared_id integer NOT NULL
);


--
-- Name: dm_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dm_messages (
    id integer NOT NULL,
    from_id integer NOT NULL,
    to_id integer NOT NULL,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone
);


--
-- Name: dm_messages_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.dm_messages_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: dm_messages_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.dm_messages_id_seq OWNED BY public.dm_messages.id;


--
-- Name: event_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_photos (
    id integer NOT NULL,
    event_id integer NOT NULL,
    pos integer DEFAULT 0 NOT NULL,
    mime text NOT NULL,
    data bytea NOT NULL
);


--
-- Name: event_photos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.event_photos_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: event_photos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.event_photos_id_seq OWNED BY public.event_photos.id;


--
-- Name: event_rsvps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.event_rsvps (
    event_id integer NOT NULL,
    user_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.events (
    id integer NOT NULL,
    user_id integer,
    title text NOT NULL,
    starts_at timestamp with time zone,
    place text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    url text,
    photo_mime text,
    photo bytea,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    date_from date,
    date_to date,
    photo_at timestamp with time zone
);


--
-- Name: events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.events_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.events_id_seq OWNED BY public.events.id;


--
-- Name: merch_store; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.merch_store (
    key text NOT NULL,
    value jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id integer NOT NULL,
    user_id integer NOT NULL,
    type text NOT NULL,
    text text NOT NULL,
    link text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: osm_cell; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.osm_cell (
    cell text NOT NULL,
    data text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: osm_roads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.osm_roads (
    tile text NOT NULL,
    gz bytea NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.photos (
    id integer NOT NULL,
    route_id integer NOT NULL,
    data_url text NOT NULL,
    is_main boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id integer,
    thumb text,
    lat double precision,
    lon double precision
);


--
-- Name: photos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.photos_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: photos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.photos_id_seq OWNED BY public.photos.id;


--
-- Name: place_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.place_comments (
    id integer NOT NULL,
    place_id integer NOT NULL,
    user_id integer,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: place_comments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.place_comments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: place_comments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.place_comments_id_seq OWNED BY public.place_comments.id;


--
-- Name: place_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.place_photos (
    id integer NOT NULL,
    place_id integer NOT NULL,
    pos integer DEFAULT 0 NOT NULL,
    mime text NOT NULL,
    data bytea NOT NULL
);


--
-- Name: place_photos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.place_photos_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: place_photos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.place_photos_id_seq OWNED BY public.place_photos.id;


--
-- Name: places; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.places (
    id integer NOT NULL,
    user_id integer,
    name text NOT NULL,
    category text DEFAULT 'ostatni'::text NOT NULL,
    locality text DEFAULT ''::text NOT NULL,
    lat double precision,
    lon double precision,
    description text DEFAULT ''::text NOT NULL,
    url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: places_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.places_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: places_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.places_id_seq OWNED BY public.places.id;


--
-- Name: points_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.points_config (
    key text NOT NULL,
    value text NOT NULL
);


--
-- Name: points_ledger; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.points_ledger (
    id integer NOT NULL,
    user_id integer NOT NULL,
    amount integer NOT NULL,
    source text NOT NULL,
    note text,
    ref text,
    by_user integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: points_ledger_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.points_ledger_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: points_ledger_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.points_ledger_id_seq OWNED BY public.points_ledger.id;


--
-- Name: post_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.post_comments (
    id integer NOT NULL,
    post_id integer NOT NULL,
    user_id integer,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: post_comments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.post_comments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: post_comments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.post_comments_id_seq OWNED BY public.post_comments.id;


--
-- Name: post_photos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.post_photos (
    id integer NOT NULL,
    post_id integer NOT NULL,
    pos integer DEFAULT 0 NOT NULL,
    mime text NOT NULL,
    data bytea NOT NULL
);


--
-- Name: post_photos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.post_photos_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: post_photos_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.post_photos_id_seq OWNED BY public.post_photos.id;


--
-- Name: posts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.posts (
    id integer NOT NULL,
    kind text NOT NULL,
    user_id integer,
    title text NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    route_id integer,
    meta jsonb
);


--
-- Name: posts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.posts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: posts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.posts_id_seq OWNED BY public.posts.id;


--
-- Name: race_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_entries (
    id integer NOT NULL,
    race_id integer NOT NULL,
    user_id integer,
    start_no integer,
    full_name text,
    bike text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT race_entries_start_no_check CHECK ((start_no > 0))
);


--
-- Name: race_entries_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.race_entries_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: race_entries_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.race_entries_id_seq OWNED BY public.race_entries.id;


--
-- Name: race_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_log (
    id integer NOT NULL,
    race_id integer NOT NULL,
    entry_id integer,
    start_no integer,
    kind text NOT NULL,
    point_no integer,
    reason text,
    by_user integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: race_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.race_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: race_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.race_log_id_seq OWNED BY public.race_log.id;


--
-- Name: race_points; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_points (
    id integer NOT NULL,
    race_id integer NOT NULL,
    no integer NOT NULL,
    name text NOT NULL,
    lat double precision NOT NULL,
    lon double precision NOT NULL,
    radius_m integer DEFAULT 35 NOT NULL,
    CONSTRAINT race_points_no_check CHECK ((no > 0)),
    CONSTRAINT race_points_radius_m_check CHECK (((radius_m >= 10) AND (radius_m <= 500)))
);


--
-- Name: race_points_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.race_points_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: race_points_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.race_points_id_seq OWNED BY public.race_points.id;


--
-- Name: race_rides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_rides (
    id integer NOT NULL,
    entry_id integer NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    consent_at timestamp with time zone DEFAULT now() NOT NULL,
    device text NOT NULL,
    device_since timestamp with time zone DEFAULT now() NOT NULL,
    rev integer DEFAULT 0 NOT NULL,
    result_rev integer DEFAULT '-1'::integer NOT NULL,
    result jsonb,
    fixes jsonb DEFAULT '{}'::jsonb NOT NULL,
    track_deleted_at timestamp with time zone
);


--
-- Name: race_rides_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.race_rides_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: race_rides_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.race_rides_id_seq OWNED BY public.race_rides.id;


--
-- Name: race_track; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.race_track (
    ride_id integer NOT NULL,
    device text NOT NULL,
    seq bigint NOT NULL,
    t0 bigint NOT NULL,
    t1 bigint NOT NULL,
    pts jsonb NOT NULL
);


--
-- Name: races; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.races (
    id integer NOT NULL,
    title text NOT NULL,
    type text NOT NULL,
    state text DEFAULT 'draft'::text NOT NULL,
    timed boolean DEFAULT false NOT NULL,
    min_percent integer DEFAULT 80 NOT NULL,
    route_id integer,
    route_name text,
    route_points jsonb,
    route_km real,
    join_code text,
    live_public boolean DEFAULT false NOT NULL,
    final jsonb,
    opened_at timestamp with time zone,
    closed_at timestamp with time zone,
    created_by integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    code_approves boolean DEFAULT false NOT NULL,
    allow_repeat boolean DEFAULT true NOT NULL,
    date_from date NOT NULL,
    date_to date NOT NULL,
    place text DEFAULT ''::text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    CONSTRAINT races_min_percent_check CHECK (((min_percent >= 1) AND (min_percent <= 100))),
    CONSTRAINT races_state_check CHECK ((state = ANY (ARRAY['draft'::text, 'open'::text, 'closed'::text, 'confirmed'::text]))),
    CONSTRAINT races_type_check CHECK ((type = ANY (ARRAY['orientacni'::text, 'trasa'::text])))
);


--
-- Name: races_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.races_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: races_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.races_id_seq OWNED BY public.races.id;


--
-- Name: ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ratings (
    route_id integer NOT NULL,
    user_id integer NOT NULL,
    stars smallint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ratings_stars_check CHECK (((stars >= 1) AND (stars <= 5)))
);


--
-- Name: region_cache; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.region_cache (
    kind text NOT NULL,
    data text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.reviews (
    id integer NOT NULL,
    route_id integer NOT NULL,
    user_id integer NOT NULL,
    text text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: reviews_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.reviews_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: reviews_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.reviews_id_seq OWNED BY public.reviews.id;


--
-- Name: roadbooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roadbooks (
    id integer NOT NULL,
    route_id integer NOT NULL,
    updated_by integer,
    status text DEFAULT 'draft'::text NOT NULL,
    data jsonb NOT NULL,
    route_fp text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: roadbooks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.roadbooks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: roadbooks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.roadbooks_id_seq OWNED BY public.roadbooks.id;


--
-- Name: route_downloads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_downloads (
    user_id integer NOT NULL,
    route_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: route_issue_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_issue_votes (
    issue_id integer NOT NULL,
    user_id integer NOT NULL,
    vote text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: route_issues; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_issues (
    id integer NOT NULL,
    route_id integer NOT NULL,
    user_id integer,
    type text NOT NULL,
    text text DEFAULT ''::text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_by integer,
    resolved_at timestamp with time zone
);


--
-- Name: route_issues_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.route_issues_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: route_issues_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.route_issues_id_seq OWNED BY public.route_issues.id;


--
-- Name: route_osm; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_osm (
    route_id integer NOT NULL,
    hash text NOT NULL,
    gz bytea NOT NULL,
    bytes integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: route_rides; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_rides (
    id integer NOT NULL,
    route_id integer NOT NULL,
    user_id integer NOT NULL,
    coverage real,
    source text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: route_rides_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.route_rides_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: route_rides_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.route_rides_id_seq OWNED BY public.route_rides.id;


--
-- Name: route_terrain; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.route_terrain (
    route_id integer NOT NULL,
    hash text NOT NULL,
    data text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: routes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.routes (
    id integer NOT NULL,
    owner_id integer NOT NULL,
    name text NOT NULL,
    description text,
    points jsonb NOT NULL,
    distance_km real NOT NULL,
    elev_gain_m real NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    gpx_updated_at timestamp with time zone,
    route_type text DEFAULT 'offroad'::text NOT NULL,
    deleted_at timestamp with time zone,
    deleted_by integer,
    source text,
    description_by integer,
    scope text DEFAULT 'online'::text NOT NULL,
    regions text[],
    regions_at timestamp with time zone,
    shape text,
    grid_code text
);


--
-- Name: routes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.routes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: routes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.routes_id_seq OWNED BY public.routes.id;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version integer NOT NULL,
    name text NOT NULL,
    checksum text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    duration_ms integer
);


--
-- Name: user_areas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_areas (
    user_id integer NOT NULL,
    idx smallint NOT NULL,
    label text DEFAULT ''::text NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    radius_km integer NOT NULL
);


--
-- Name: user_blocks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_blocks (
    user_id integer NOT NULL,
    blocked_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_logins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_logins (
    id integer NOT NULL,
    user_id integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: user_logins_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_logins_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_logins_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_logins_id_seq OWNED BY public.user_logins.id;


--
-- Name: user_people; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_people (
    user_id integer NOT NULL,
    visible boolean DEFAULT false NOT NULL,
    bio text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username text NOT NULL,
    password_hash text NOT NULL,
    display_name text NOT NULL,
    is_approved boolean DEFAULT false NOT NULL,
    role text DEFAULT 'user'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_login_at timestamp with time zone,
    last_seen_at timestamp with time zone,
    must_change_password boolean DEFAULT false NOT NULL,
    reset_requested_at timestamp with time zone,
    extra_slots integer DEFAULT 0 NOT NULL,
    bike text,
    ride_m double precision DEFAULT 0 NOT NULL,
    ride_m_at timestamp with time zone,
    badges_seen jsonb DEFAULT '[]'::jsonb NOT NULL,
    badges_earned jsonb DEFAULT '{}'::jsonb NOT NULL,
    token_version integer DEFAULT 0 NOT NULL,
    import_pending boolean DEFAULT false NOT NULL,
    import_code_at timestamp with time zone
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: chat_messages id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages ALTER COLUMN id SET DEFAULT nextval('public.chat_messages_id_seq'::regclass);


--
-- Name: client_errors id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_errors ALTER COLUMN id SET DEFAULT nextval('public.client_errors_id_seq'::regclass);


--
-- Name: dm_messages id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages ALTER COLUMN id SET DEFAULT nextval('public.dm_messages_id_seq'::regclass);


--
-- Name: event_photos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_photos ALTER COLUMN id SET DEFAULT nextval('public.event_photos_id_seq'::regclass);


--
-- Name: events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.events ALTER COLUMN id SET DEFAULT nextval('public.events_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: photos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photos ALTER COLUMN id SET DEFAULT nextval('public.photos_id_seq'::regclass);


--
-- Name: place_comments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_comments ALTER COLUMN id SET DEFAULT nextval('public.place_comments_id_seq'::regclass);


--
-- Name: place_photos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_photos ALTER COLUMN id SET DEFAULT nextval('public.place_photos_id_seq'::regclass);


--
-- Name: places id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places ALTER COLUMN id SET DEFAULT nextval('public.places_id_seq'::regclass);


--
-- Name: points_ledger id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.points_ledger ALTER COLUMN id SET DEFAULT nextval('public.points_ledger_id_seq'::regclass);


--
-- Name: post_comments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments ALTER COLUMN id SET DEFAULT nextval('public.post_comments_id_seq'::regclass);


--
-- Name: post_photos id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_photos ALTER COLUMN id SET DEFAULT nextval('public.post_photos_id_seq'::regclass);


--
-- Name: posts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts ALTER COLUMN id SET DEFAULT nextval('public.posts_id_seq'::regclass);


--
-- Name: race_entries id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries ALTER COLUMN id SET DEFAULT nextval('public.race_entries_id_seq'::regclass);


--
-- Name: race_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_log ALTER COLUMN id SET DEFAULT nextval('public.race_log_id_seq'::regclass);


--
-- Name: race_points id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_points ALTER COLUMN id SET DEFAULT nextval('public.race_points_id_seq'::regclass);


--
-- Name: race_rides id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_rides ALTER COLUMN id SET DEFAULT nextval('public.race_rides_id_seq'::regclass);


--
-- Name: races id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.races ALTER COLUMN id SET DEFAULT nextval('public.races_id_seq'::regclass);


--
-- Name: reviews id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews ALTER COLUMN id SET DEFAULT nextval('public.reviews_id_seq'::regclass);


--
-- Name: roadbooks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadbooks ALTER COLUMN id SET DEFAULT nextval('public.roadbooks_id_seq'::regclass);


--
-- Name: route_issues id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issues ALTER COLUMN id SET DEFAULT nextval('public.route_issues_id_seq'::regclass);


--
-- Name: route_rides id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_rides ALTER COLUMN id SET DEFAULT nextval('public.route_rides_id_seq'::regclass);


--
-- Name: routes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes ALTER COLUMN id SET DEFAULT nextval('public.routes_id_seq'::regclass);


--
-- Name: user_logins id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_logins ALTER COLUMN id SET DEFAULT nextval('public.user_logins_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: app_settings app_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_settings
    ADD CONSTRAINT app_settings_pkey PRIMARY KEY (key);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: client_errors client_errors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_errors
    ADD CONSTRAINT client_errors_pkey PRIMARY KEY (id);


--
-- Name: dm_clears dm_clears_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_clears
    ADD CONSTRAINT dm_clears_pkey PRIMARY KEY (user_id, peer_id);


--
-- Name: dm_messages dm_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages
    ADD CONSTRAINT dm_messages_pkey PRIMARY KEY (id);


--
-- Name: event_photos event_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_photos
    ADD CONSTRAINT event_photos_pkey PRIMARY KEY (id);


--
-- Name: event_rsvps event_rsvps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_rsvps
    ADD CONSTRAINT event_rsvps_pkey PRIMARY KEY (event_id, user_id);


--
-- Name: events events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);


--
-- Name: merch_store merch_store_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.merch_store
    ADD CONSTRAINT merch_store_pkey PRIMARY KEY (key);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: osm_cell osm_cell_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.osm_cell
    ADD CONSTRAINT osm_cell_pkey PRIMARY KEY (cell);


--
-- Name: osm_roads osm_roads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.osm_roads
    ADD CONSTRAINT osm_roads_pkey PRIMARY KEY (tile);


--
-- Name: photos photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photos
    ADD CONSTRAINT photos_pkey PRIMARY KEY (id);


--
-- Name: place_comments place_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_comments
    ADD CONSTRAINT place_comments_pkey PRIMARY KEY (id);


--
-- Name: place_photos place_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_photos
    ADD CONSTRAINT place_photos_pkey PRIMARY KEY (id);


--
-- Name: places places_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_pkey PRIMARY KEY (id);


--
-- Name: points_config points_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.points_config
    ADD CONSTRAINT points_config_pkey PRIMARY KEY (key);


--
-- Name: points_ledger points_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.points_ledger
    ADD CONSTRAINT points_ledger_pkey PRIMARY KEY (id);


--
-- Name: post_comments post_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_pkey PRIMARY KEY (id);


--
-- Name: post_photos post_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_photos
    ADD CONSTRAINT post_photos_pkey PRIMARY KEY (id);


--
-- Name: posts posts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_pkey PRIMARY KEY (id);


--
-- Name: race_entries race_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries
    ADD CONSTRAINT race_entries_pkey PRIMARY KEY (id);


--
-- Name: race_entries race_entries_race_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries
    ADD CONSTRAINT race_entries_race_id_user_id_key UNIQUE (race_id, user_id);


--
-- Name: race_log race_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_log
    ADD CONSTRAINT race_log_pkey PRIMARY KEY (id);


--
-- Name: race_points race_points_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_points
    ADD CONSTRAINT race_points_pkey PRIMARY KEY (id);


--
-- Name: race_points race_points_race_id_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_points
    ADD CONSTRAINT race_points_race_id_no_key UNIQUE (race_id, no);


--
-- Name: race_rides race_rides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_rides
    ADD CONSTRAINT race_rides_pkey PRIMARY KEY (id);


--
-- Name: race_track race_track_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_track
    ADD CONSTRAINT race_track_pkey PRIMARY KEY (ride_id, device, seq);


--
-- Name: races races_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.races
    ADD CONSTRAINT races_pkey PRIMARY KEY (id);


--
-- Name: ratings ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_pkey PRIMARY KEY (route_id, user_id);


--
-- Name: region_cache region_cache_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.region_cache
    ADD CONSTRAINT region_cache_pkey PRIMARY KEY (kind);


--
-- Name: reviews reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_pkey PRIMARY KEY (id);


--
-- Name: reviews reviews_route_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_route_id_user_id_key UNIQUE (route_id, user_id);


--
-- Name: roadbooks roadbooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadbooks
    ADD CONSTRAINT roadbooks_pkey PRIMARY KEY (id);


--
-- Name: roadbooks roadbooks_route_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadbooks
    ADD CONSTRAINT roadbooks_route_id_key UNIQUE (route_id);


--
-- Name: route_downloads route_downloads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_downloads
    ADD CONSTRAINT route_downloads_pkey PRIMARY KEY (user_id, route_id);


--
-- Name: route_issue_votes route_issue_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issue_votes
    ADD CONSTRAINT route_issue_votes_pkey PRIMARY KEY (issue_id, user_id);


--
-- Name: route_issues route_issues_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issues
    ADD CONSTRAINT route_issues_pkey PRIMARY KEY (id);


--
-- Name: route_osm route_osm_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_osm
    ADD CONSTRAINT route_osm_pkey PRIMARY KEY (route_id);


--
-- Name: route_rides route_rides_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_rides
    ADD CONSTRAINT route_rides_pkey PRIMARY KEY (id);


--
-- Name: route_terrain route_terrain_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_terrain
    ADD CONSTRAINT route_terrain_pkey PRIMARY KEY (route_id);


--
-- Name: routes routes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: race_entries uq_race_entries_no; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries
    ADD CONSTRAINT uq_race_entries_no UNIQUE (race_id, start_no) DEFERRABLE INITIALLY DEFERRED;


--
-- Name: user_areas user_areas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_areas
    ADD CONSTRAINT user_areas_pkey PRIMARY KEY (user_id, idx);


--
-- Name: user_blocks user_blocks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_blocks
    ADD CONSTRAINT user_blocks_pkey PRIMARY KEY (user_id, blocked_id);


--
-- Name: user_logins user_logins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_logins
    ADD CONSTRAINT user_logins_pkey PRIMARY KEY (id);


--
-- Name: user_people user_people_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_people
    ADD CONSTRAINT user_people_pkey PRIMARY KEY (user_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: dm_pair_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dm_pair_idx ON public.dm_messages USING btree (from_id, to_id, id);


--
-- Name: dm_to_unread_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dm_to_unread_idx ON public.dm_messages USING btree (to_id, read_at);


--
-- Name: idx_client_errors_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_client_errors_created ON public.client_errors USING btree (created_at);


--
-- Name: idx_event_photos_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_event_photos_event ON public.event_photos USING btree (event_id);


--
-- Name: idx_events_from; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_from ON public.events USING btree (date_from);


--
-- Name: idx_photos_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_photos_route ON public.photos USING btree (route_id);


--
-- Name: idx_place_comments_place; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_place_comments_place ON public.place_comments USING btree (place_id, id);


--
-- Name: idx_place_photos_place; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_place_photos_place ON public.place_photos USING btree (place_id, pos);


--
-- Name: idx_places_cat; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_places_cat ON public.places USING btree (category, id DESC);


--
-- Name: idx_places_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_places_pos ON public.places USING btree (lat, lon);


--
-- Name: idx_points_ledger_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_points_ledger_user ON public.points_ledger USING btree (user_id, id DESC);


--
-- Name: idx_post_comments_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_post_comments_post ON public.post_comments USING btree (post_id, id);


--
-- Name: idx_post_photos_post; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_post_photos_post ON public.post_photos USING btree (post_id, pos);


--
-- Name: idx_posts_kind; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_posts_kind ON public.posts USING btree (kind, id DESC);


--
-- Name: idx_posts_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_posts_route ON public.posts USING btree (route_id) WHERE (route_id IS NOT NULL);


--
-- Name: idx_race_entries_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_race_entries_user ON public.race_entries USING btree (user_id);


--
-- Name: idx_race_log_race; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_race_log_race ON public.race_log USING btree (race_id, id);


--
-- Name: idx_race_rides_entry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_race_rides_entry ON public.race_rides USING btree (entry_id);


--
-- Name: idx_race_track_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_race_track_time ON public.race_track USING btree (ride_id, t0);


--
-- Name: idx_reviews_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reviews_route ON public.reviews USING btree (route_id);


--
-- Name: idx_route_issues_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_route_issues_pos ON public.route_issues USING btree (lat, lng);


--
-- Name: idx_route_issues_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_route_issues_route ON public.route_issues USING btree (route_id, status);


--
-- Name: idx_route_rides_route; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_route_rides_route ON public.route_rides USING btree (route_id, created_at);


--
-- Name: idx_route_rides_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_route_rides_user ON public.route_rides USING btree (user_id, route_id, created_at);


--
-- Name: idx_routes_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routes_owner ON public.routes USING btree (owner_id);


--
-- Name: idx_user_logins_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_logins_user ON public.user_logins USING btree (user_id, created_at);


--
-- Name: notif_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notif_user_idx ON public.notifications USING btree (user_id, id);


--
-- Name: uq_points_ledger_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_points_ledger_ref ON public.points_ledger USING btree (user_id, source, ref) WHERE (ref IS NOT NULL);


--
-- Name: uq_race_rides_running; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_race_rides_running ON public.race_rides USING btree (entry_id) WHERE (finished_at IS NULL);


--
-- Name: app_settings app_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_settings
    ADD CONSTRAINT app_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: chat_messages chat_messages_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: client_errors client_errors_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_errors
    ADD CONSTRAINT client_errors_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: dm_clears dm_clears_peer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_clears
    ADD CONSTRAINT dm_clears_peer_id_fkey FOREIGN KEY (peer_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: dm_clears dm_clears_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_clears
    ADD CONSTRAINT dm_clears_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: dm_messages dm_messages_from_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages
    ADD CONSTRAINT dm_messages_from_id_fkey FOREIGN KEY (from_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: dm_messages dm_messages_to_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dm_messages
    ADD CONSTRAINT dm_messages_to_id_fkey FOREIGN KEY (to_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: event_photos event_photos_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_photos
    ADD CONSTRAINT event_photos_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;


--
-- Name: event_rsvps event_rsvps_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_rsvps
    ADD CONSTRAINT event_rsvps_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE CASCADE;


--
-- Name: event_rsvps event_rsvps_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.event_rsvps
    ADD CONSTRAINT event_rsvps_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: events events_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: photos photos_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.photos
    ADD CONSTRAINT photos_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: place_comments place_comments_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_comments
    ADD CONSTRAINT place_comments_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE CASCADE;


--
-- Name: place_comments place_comments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_comments
    ADD CONSTRAINT place_comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: place_photos place_photos_place_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.place_photos
    ADD CONSTRAINT place_photos_place_id_fkey FOREIGN KEY (place_id) REFERENCES public.places(id) ON DELETE CASCADE;


--
-- Name: places places_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.places
    ADD CONSTRAINT places_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: points_ledger points_ledger_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.points_ledger
    ADD CONSTRAINT points_ledger_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: post_comments post_comments_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;


--
-- Name: post_comments post_comments_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_comments
    ADD CONSTRAINT post_comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: post_photos post_photos_post_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.post_photos
    ADD CONSTRAINT post_photos_post_id_fkey FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE CASCADE;


--
-- Name: posts posts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.posts
    ADD CONSTRAINT posts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: race_entries race_entries_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries
    ADD CONSTRAINT race_entries_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.races(id) ON DELETE CASCADE;


--
-- Name: race_entries race_entries_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_entries
    ADD CONSTRAINT race_entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: race_log race_log_by_user_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_log
    ADD CONSTRAINT race_log_by_user_fkey FOREIGN KEY (by_user) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: race_log race_log_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_log
    ADD CONSTRAINT race_log_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.race_entries(id) ON DELETE SET NULL;


--
-- Name: race_log race_log_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_log
    ADD CONSTRAINT race_log_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.races(id) ON DELETE CASCADE;


--
-- Name: race_points race_points_race_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_points
    ADD CONSTRAINT race_points_race_id_fkey FOREIGN KEY (race_id) REFERENCES public.races(id) ON DELETE CASCADE;


--
-- Name: race_rides race_rides_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_rides
    ADD CONSTRAINT race_rides_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES public.race_entries(id) ON DELETE CASCADE;


--
-- Name: race_track race_track_ride_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.race_track
    ADD CONSTRAINT race_track_ride_id_fkey FOREIGN KEY (ride_id) REFERENCES public.race_rides(id) ON DELETE CASCADE;


--
-- Name: races races_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.races
    ADD CONSTRAINT races_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: races races_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.races
    ADD CONSTRAINT races_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE SET NULL;


--
-- Name: ratings ratings_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: ratings ratings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: reviews reviews_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: reviews reviews_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.reviews
    ADD CONSTRAINT reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: roadbooks roadbooks_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadbooks
    ADD CONSTRAINT roadbooks_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: roadbooks roadbooks_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadbooks
    ADD CONSTRAINT roadbooks_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: route_downloads route_downloads_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_downloads
    ADD CONSTRAINT route_downloads_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: route_downloads route_downloads_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_downloads
    ADD CONSTRAINT route_downloads_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: route_issue_votes route_issue_votes_issue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issue_votes
    ADD CONSTRAINT route_issue_votes_issue_id_fkey FOREIGN KEY (issue_id) REFERENCES public.route_issues(id) ON DELETE CASCADE;


--
-- Name: route_issue_votes route_issue_votes_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issue_votes
    ADD CONSTRAINT route_issue_votes_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: route_issues route_issues_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issues
    ADD CONSTRAINT route_issues_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: route_issues route_issues_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issues
    ADD CONSTRAINT route_issues_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: route_issues route_issues_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_issues
    ADD CONSTRAINT route_issues_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: route_rides route_rides_route_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_rides
    ADD CONSTRAINT route_rides_route_id_fkey FOREIGN KEY (route_id) REFERENCES public.routes(id) ON DELETE CASCADE;


--
-- Name: route_rides route_rides_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.route_rides
    ADD CONSTRAINT route_rides_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: routes routes_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routes
    ADD CONSTRAINT routes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_areas user_areas_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_areas
    ADD CONSTRAINT user_areas_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_blocks user_blocks_blocked_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_blocks
    ADD CONSTRAINT user_blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_blocks user_blocks_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_blocks
    ADD CONSTRAINT user_blocks_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_logins user_logins_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_logins
    ADD CONSTRAINT user_logins_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: user_people user_people_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_people
    ADD CONSTRAINT user_people_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


