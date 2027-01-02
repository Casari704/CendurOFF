-- 008_race_always_timed – závod typu Trasa se vždy řadí podle času, orientační závod nikdy (tam rozhodují kilometry)
UPDATE races SET timed = (type = 'trasa') WHERE timed IS DISTINCT FROM (type = 'trasa');
