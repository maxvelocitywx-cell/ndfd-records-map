import React, { useState, useEffect } from 'react';
import * as d3 from 'd3';

// API Configuration - change this to your backend URL
const API_BASE_URL = 'http://localhost:3001/api';

// Fallback data if API is unavailable
const FALLBACK_DATA = {
  d1: {
    himax: [
      { id: 'DEN', city: 'Denver', state: 'CO', lat: 39.86, lon: -104.67, fcstTemp: 68, recordTemp: 66, recordYear: 1955, diff: 2 },
      { id: 'OKC', city: 'Oklahoma City', state: 'OK', lat: 35.39, lon: -97.60, fcstTemp: 75, recordTemp: 74, recordYear: 1889, diff: 1 },
      { id: 'DFW', city: 'Dallas-Fort Worth', state: 'TX', lat: 32.90, lon: -97.04, fcstTemp: 78, recordTemp: 77, recordYear: 1933, diff: 1 },
    ],
    lomin: [],
    lomax: [],
    himin: []
  }
};

const recordTypes = {
  himax: {
    label: 'High Max',
    color: '#ff3333',
    description: 'Record highest maximum temperature',
    nearColor: '#ff3333',      // Normal red for near records
    tieColor: '#8b0000',        // Dark red for tie record dots
    tieTextColor: '#ff5555',    // Brighter red for tie record text (readable)
    breakColor: '#FF00EA'       // Bright pink for broken records
  },
  lomin: {
    label: 'Low Min',
    color: '#3388ff',
    description: 'Record lowest minimum temperature',
    nearColor: '#87ceeb',       // Light blue for near records
    tieColor: '#00bfff',        // Cyan blue for tie records
    tieTextColor: '#00d4ff',    // Slightly brighter cyan for text
    breakColor: '#00008b'       // Dark blue for broken records
  },
  lomax: {
    label: 'Low Max',
    color: '#66bbff',
    description: 'Record lowest maximum temperature',
    nearColor: '#87ceeb',       // Light blue for near records
    tieColor: '#00bfff',        // Cyan blue for tie records
    tieTextColor: '#00d4ff',    // Slightly brighter cyan for text
    breakColor: '#00008b'       // Dark blue for broken records
  },
  himin: {
    label: 'High Min',
    color: '#ff8833',
    description: 'Record highest minimum temperature',
    nearColor: '#ff8833',       // Same orange for near records
    tieColor: '#cc6600',        // Darker orange for tie records
    tieTextColor: '#ff8833',    // Brighter orange for text (readable)
    breakColor: '#994400'       // Very dark orange for broken records
  }
};

// US States TopoJSON URL
const US_STATES_URL = 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json';

const NDFDRecordsMap = () => {
  const [selectedType, setSelectedType] = useState('himax');
  const [selectedDay, setSelectedDay] = useState(1);
  const [selectedStation, setSelectedStation] = useState(null);
  const [hoveredStation, setHoveredStation] = useState(null);
  const [usGeoData, setUsGeoData] = useState(null);
  const [recordsData, setRecordsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [dimensions] = useState({ width: 1400, height: 850 });
  const [temperatureData, setTemperatureData] = useState([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [popupPosition, setPopupPosition] = useState(null);
  const [isDraggingPopup, setIsDraggingPopup] = useState(false);
  const [popupDragStart, setPopupDragStart] = useState({ x: 0, y: 0 });

  // Simple topojson feature extraction
  function topojsonFeature(topology, obj) {
    const arcs = topology.arcs;
    
    function arcToCoords(arcIndex) {
      const arc = arcs[arcIndex < 0 ? ~arcIndex : arcIndex];
      let coords = [];
      let x = 0, y = 0;
      
      for (const [dx, dy] of arc) {
        x += dx;
        y += dy;
        const point = topology.transform 
          ? [x * topology.transform.scale[0] + topology.transform.translate[0],
             y * topology.transform.scale[1] + topology.transform.translate[1]]
          : [x, y];
        coords.push(point);
      }
      
      if (arcIndex < 0) coords.reverse();
      return coords;
    }
    
    function decodeRing(ring) {
      let coords = [];
      for (const arcIndex of ring) {
        const arcCoords = arcToCoords(arcIndex);
        coords = coords.concat(arcIndex === ring[0] ? arcCoords : arcCoords.slice(1));
      }
      return coords;
    }
    
    function decodeGeometry(geom) {
      if (geom.type === 'Polygon') {
        return { type: 'Polygon', coordinates: geom.arcs.map(decodeRing) };
      } else if (geom.type === 'MultiPolygon') {
        return { type: 'MultiPolygon', coordinates: geom.arcs.map(polygon => polygon.map(decodeRing)) };
      }
      return geom;
    }
    
    return {
      type: 'FeatureCollection',
      features: obj.geometries.map((geom) => ({
        type: 'Feature',
        id: geom.id,
        properties: geom.properties || {},
        geometry: decodeGeometry(geom)
      }))
    };
  }

  // Load US map data
  useEffect(() => {
    fetch(US_STATES_URL)
      .then(res => res.json())
      .then(topology => {
        const feature = topojsonFeature(topology, topology.objects.states);
        setUsGeoData(feature);
      })
      .catch(err => {
        console.error('Failed to load map:', err);
      });
  }, []);

  // Fetch records data from API
  useEffect(() => {
    async function fetchData() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(`${API_BASE_URL}/records`);

        if (!response.ok) {
          throw new Error(`API error: ${response.status}`);
        }

        const result = await response.json();
        setRecordsData(result.data);
        setLastUpdated(result.lastUpdated);
        console.log('Loaded records data:', result);
      } catch (err) {
        console.error('Failed to fetch records:', err);
        setError(err.message);
        // Use fallback data
        setRecordsData(FALLBACK_DATA);
      } finally {
        setLoading(false);
      }
    }

    fetchData();

    // Refresh every 5 minutes
    const interval = setInterval(fetchData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Fetch temperature grid data when day or type changes
  useEffect(() => {
    async function fetchTemperatureData() {
      try {
        // Determine if we need high or low temps based on record type:
        // himax (High Max) -> high temps (21z tmax2m)
        // lomax (Low Max) -> high temps (21z tmax2m)
        // himin (High Min) -> low temps (12z tmin2m)
        // lomin (Low Min) -> low temps (12z tmin2m)
        const tempType = (selectedType === 'himin' || selectedType === 'lomin') ? 'low' : 'high';

        const response = await fetch(`${API_BASE_URL}/temperature-grid/${selectedDay}?type=${tempType}`);
        if (response.ok) {
          const result = await response.json();
          console.log(`Loaded ${result.points?.length || 0} ${tempType} temperature points for day ${selectedDay}`);
          setTemperatureData(result.points || []);
        } else {
          console.error('Failed to fetch temperature data:', response.status);
        }
      } catch (err) {
        console.error('Failed to fetch temperature data:', err);
      }
    }

    if (recordsData) {
      fetchTemperatureData();
    }
  }, [selectedDay, selectedType, recordsData]);

  // Get current day's data
  const dayKey = `d${selectedDay}`;
  const currentDayData = recordsData?.[dayKey] || { himax: [], lomin: [], lomax: [], himin: [] };
  const currentData = currentDayData[selectedType] || [];

  // Fixed temperature range for consistent color scale
  const tempRange = { min: -40, max: 110 };

  // Zoom handlers
  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setZoom(prev => Math.max(1, Math.min(10, prev * delta)));
  };

  const handleMouseDown = (e) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e) => {
    if (isDragging) {
      setPan({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleZoomIn = () => {
    setZoom(prev => Math.min(10, prev * 1.2));
  };

  const handleZoomOut = () => {
    setZoom(prev => Math.max(1, prev / 1.2));
  };

  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Popup drag handlers
  const handlePopupMouseDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPopup(true);

    // Get the popup's current position from the DOM if not yet set
    const popup = e.currentTarget;
    const rect = popup.getBoundingClientRect();
    const currentPos = popupPosition || { x: rect.left, y: rect.top };

    setPopupDragStart({
      x: e.clientX - currentPos.x,
      y: e.clientY - currentPos.y
    });
  };

  const handlePopupMouseMove = (e) => {
    if (isDraggingPopup) {
      setPopupPosition({
        x: e.clientX - popupDragStart.x,
        y: e.clientY - popupDragStart.y
      });
    }
  };

  const handlePopupMouseUp = () => {
    setIsDraggingPopup(false);
  };

  // Create projection for US map (Albers USA)
  const projection = d3.geoAlbersUsa()
    .scale(1400)
    .translate([dimensions.width / 2, dimensions.height / 2]);

  const pathGenerator = d3.geoPath().projection(projection);

  // Temperature to color scale - matching NDFD color table
  const tempToColor = d3.scaleLinear()
    .domain([-40, -20, 0, 10, 20, 32, 40, 50, 60, 70, 80, 90, 100, 110])
    .range([
      '#9400d3', // -40°F - dark violet
      '#4b0082', // -20°F - indigo
      '#0000cd', // 0°F - medium blue
      '#0066ff', // 10°F - blue
      '#00bfff', // 20°F - deep sky blue
      '#00ced1', // 32°F - dark turquoise
      '#2e8b57', // 40°F - sea green
      '#9acd32', // 50°F - yellow green
      '#ffff00', // 60°F - yellow
      '#ffa500', // 70°F - orange
      '#ff4500', // 80°F - orange red
      '#dc143c', // 90°F - crimson
      '#ffb6c1', // 100°F - light pink
      '#ffffff'  // 110°F - white
    ])
    .clamp(true);

  // Get color based on record status (for marker dots)
  const getStationColor = (station, type) => {
    const typeConfig = recordTypes[type];
    const diff = station.diff;

    // For high max and high min: positive diff means breaking record
    // For low min and low max: negative diff means breaking record
    if (type === 'himax' || type === 'himin') {
      if (diff === 0) return typeConfig.tieColor;      // Tie
      if (diff > 0) return typeConfig.breakColor;      // Breaking record
      return typeConfig.nearColor;                      // Near record
    } else {
      // lomin or lomax
      if (diff === 0) return typeConfig.tieColor;      // Tie
      if (diff < 0) return typeConfig.breakColor;      // Breaking record
      return typeConfig.nearColor;                      // Near record
    }
  };

  // Get text color for tooltips (uses tieTextColor for better readability)
  const getStationTextColor = (station, type) => {
    const typeConfig = recordTypes[type];
    const diff = station.diff;

    if (type === 'himax' || type === 'himin') {
      if (diff === 0) return typeConfig.tieTextColor;  // Tie - brighter color for text
      if (diff > 0) return typeConfig.breakColor;      // Breaking record
      return typeConfig.nearColor;                      // Near record
    } else {
      // lomin or lomax
      if (diff === 0) return typeConfig.tieTextColor;  // Tie - brighter color for text
      if (diff < 0) return typeConfig.breakColor;      // Breaking record
      return typeConfig.nearColor;                      // Near record
    }
  };

  const getStatusText = (diff, type) => {
    if (diff === 0) return 'TIE';
    if (type === 'lomin' || type === 'lomax') {
      return diff < 0 ? 'BREAK' : 'NEAR';
    }
    return diff > 0 ? 'BREAK' : 'NEAR';
  };
  
  const formatDate = (daysFromNow) => {
    const date = new Date();
    date.setDate(date.getDate() + daysFromNow - 1);
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatDateShort = (daysFromNow) => {
    const date = new Date();
    date.setDate(date.getDate() + daysFromNow - 1);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  // Count records for each type for current day
  const getRecordCount = (type) => {
    return (currentDayData[type] || []).length;
  };

  // Get total counts for all days
  const getTotalCounts = () => {
    if (!recordsData) return {};
    const counts = {};
    for (let d = 1; d <= 7; d++) {
      const dayData = recordsData[`d${d}`] || {};
      counts[`d${d}`] = {
        himax: (dayData.himax || []).length,
        lomin: (dayData.lomin || []).length,
        lomax: (dayData.lomax || []).length,
        himin: (dayData.himin || []).length,
        total: (dayData.himax || []).length + (dayData.lomin || []).length + 
               (dayData.lomax || []).length + (dayData.himin || []).length
      };
    }
    return counts;
  };

  const totalCounts = getTotalCounts();

  return (
    <div className="min-h-screen text-white" style={{ backgroundColor: '#000', fontFamily: "Arial Black, Arial Bold, Gadget, sans-serif" }}>
      {/* Header */}
      <div style={{ backgroundColor: '#000', borderBottom: '3px solid white', padding: '16px 24px' }}>
        <div style={{ maxWidth: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              width: 0,
              height: 0,
              borderTop: '15px solid transparent',
              borderLeft: '24px solid #ff0000',
              borderBottom: '15px solid transparent'
            }}/>
            <div>
              <h1 style={{ fontSize: '1.75rem', fontWeight: '900', letterSpacing: '0.5px', textTransform: 'uppercase', margin: 0, lineHeight: 1.2, color: '#fff' }}>
                Record Breaking Temperature Tracker
              </h1>
              <p style={{ fontSize: '0.7rem', fontWeight: '600', letterSpacing: '0.15em', textTransform: 'uppercase', opacity: 0.85, margin: '4px 0 0 0', color: '#fff' }}>
                NDFD Forecast Records (Tie or Break/Near)
              </p>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <img src="/logo.png" alt="Logo" style={{ height: '40px', objectFit: 'contain' }} />
            {lastUpdated && (
              <p style={{ fontSize: '0.65rem', color: '#888', marginTop: '4px', opacity: 0.8 }}>
                Data updated: {new Date(lastUpdated).toLocaleTimeString()}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div style={{ backgroundColor: '#111', borderBottom: '1px solid #333', padding: '12px 24px' }}>
        <div style={{ maxWidth: '100%', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* Record Type Selector */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {Object.entries(recordTypes).map(([key, { label, color }]) => (
              <button
                key={key}
                onClick={() => setSelectedType(key)}
                style={{
                  backgroundColor: color,
                  color: '#fff',
                  padding: '8px 16px',
                  borderRadius: '6px',
                  border: selectedType === key ? '2px solid white' : '2px solid transparent',
                  fontWeight: '700',
                  fontSize: '0.875rem',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  opacity: selectedType === key ? 1 : 0.7,
                  transition: 'all 0.2s',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
                onMouseEnter={(e) => { if (selectedType !== key) e.currentTarget.style.opacity = '1'; }}
                onMouseLeave={(e) => { if (selectedType !== key) e.currentTarget.style.opacity = '0.7'; }}
              >
                {label}
                <span style={{
                  backgroundColor: 'rgba(0,0,0,0.4)',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  fontSize: '0.75rem',
                  fontWeight: '900'
                }}>
                  {getRecordCount(key)}
                </span>
              </button>
            ))}
          </div>

          {/* Day Selector with counts */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {[1, 2, 3, 4, 5, 6, 7].map(day => {
              const dayCount = totalCounts[`d${day}`]?.total || 0;
              const isSelected = selectedDay === day;

              return (
                <button
                  key={day}
                  onClick={() => setSelectedDay(day)}
                  style={{
                    minWidth: '70px',
                    height: '52px',
                    backgroundColor: isSelected ? '#1e40af' : '#2a2a2a',
                    color: '#fff',
                    border: isSelected ? '2px solid white' : '2px solid #444',
                    borderRadius: '4px',
                    fontWeight: '900',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.2s',
                    padding: '4px 8px'
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = '#3a3a3a';
                      e.currentTarget.style.borderColor = '#666';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) {
                      e.currentTarget.style.backgroundColor = '#2a2a2a';
                      e.currentTarget.style.borderColor = '#444';
                    }
                  }}
                >
                  <span style={{ fontSize: '0.7rem', letterSpacing: '0.03em', opacity: 0.9, lineHeight: 1.1 }}>{formatDateShort(day)}</span>
                  <span style={{ fontSize: '0.6rem', letterSpacing: '0.05em', opacity: 0.7, marginTop: '2px' }}>(D{day})</span>
                  <span style={{ fontSize: '1.05rem', lineHeight: 1, marginTop: '2px' }}>{dayCount}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '12px' }}>
          <p style={{ color: '#999', fontSize: '0.875rem', margin: 0 }}>
            Showing forecast for: <span style={{ color: '#fff', fontWeight: '600' }}>{formatDate(selectedDay)}</span>
            {currentData.length === 0 && !loading && (
              <span style={{ marginLeft: '8px', color: '#ffa500' }}>(No {recordTypes[selectedType].label} records forecast)</span>
            )}
          </p>
          {error && (
            <p style={{ color: '#ffa500', fontSize: '0.75rem', margin: 0 }}>Using cached data - API unavailable</p>
          )}
        </div>
      </div>

      {/* Map Container - Centered */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '20px', backgroundColor: '#000' }}>
        <div style={{ position: 'relative', maxWidth: '1400px', width: '100%' }}>
          {/* Zoom Controls */}
          <div style={{ position: 'absolute', top: '10px', right: '10px', zIndex: 100, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            onClick={handleZoomIn}
            style={{
              width: '40px',
              height: '40px',
              backgroundColor: 'rgba(0,0,0,0.8)',
              border: '2px solid white',
              borderRadius: '4px',
              color: 'white',
              fontSize: '24px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title="Zoom In"
          >
            +
          </button>
          <button
            onClick={handleZoomOut}
            style={{
              width: '40px',
              height: '40px',
              backgroundColor: 'rgba(0,0,0,0.8)',
              border: '2px solid white',
              borderRadius: '4px',
              color: 'white',
              fontSize: '24px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title="Zoom Out"
          >
            −
          </button>
          <button
            onClick={handleResetZoom}
            style={{
              width: '40px',
              height: '40px',
              backgroundColor: 'rgba(0,0,0,0.8)',
              border: '2px solid white',
              borderRadius: '4px',
              color: 'white',
              fontSize: '12px',
              fontWeight: 'bold',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            title="Reset Zoom"
          >
            ⊙
          </button>
        </div>

        {/* Map Container */}
        <div style={{ position: 'relative', width: '100%' }}>
          <svg
            viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
            className="w-full"
            style={{ maxHeight: '70vh', cursor: isDragging ? 'grabbing' : 'grab', position: 'relative' }}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            <defs>
              {/* Glow filter for markers */}
              <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
                <feMerge>
                  <feMergeNode in="coloredBlur"/>
                  <feMergeNode in="SourceGraphic"/>
                </feMerge>
              </filter>
              {/* Blur filter for temperature points */}
              <filter id="tempBlur" x="-100%" y="-100%" width="300%" height="300%">
                <feGaussianBlur stdDeviation="8" />
              </filter>
            </defs>

            {/* Transparent background to maintain SVG coordinate system */}
            <rect width={dimensions.width} height={dimensions.height} fill="transparent" />

            {/* Zoomable/Pannable Group */}
            <g transform={`translate(${pan.x / zoom}, ${pan.y / zoom}) scale(${zoom})`}>

          {/* Temperature Grid Layer - clipped to CONUS states */}
          <defs>
            <clipPath id="conus-clip">
              {usGeoData && usGeoData.features
                .filter(feature => {
                  // Exclude Alaska (02) and Hawaii (15) by FIPS code
                  const fips = feature.properties?.STATEFP || feature.id;
                  return fips !== '02' && fips !== '15' && fips !== 2 && fips !== 15;
                })
                .map((feature, i) => {
                  const path = pathGenerator(feature);
                  return path ? <path key={`clip-${i}`} d={path} /> : null;
                })}
            </clipPath>
          </defs>
          <g clipPath="url(#conus-clip)">
            {temperatureData.length > 0 && temperatureData.map((point, i) => {
              // Filter to CONUS lat/lon bounds
              if (point.lat < 24 || point.lat > 49.5 || point.lon < -125 || point.lon > -66) {
                return null;
              }

              const coords = projection([point.lon, point.lat]);
              if (!coords) return null;
              const [x, y] = coords;

              // Color based on temperature
              const tempColor = tempToColor(point.temp);

              return (
                <circle
                  key={`temp-${i}`}
                  cx={x}
                  cy={y}
                  r={25}
                  fill={tempColor}
                  opacity={0.85}
                  filter="url(#tempBlur)"
                  style={{ pointerEvents: 'none' }}
                />
              );
            })}
          </g>

          {/* US States Boundaries */}
          {usGeoData && usGeoData.features.map((feature, i) => {
            const path = pathGenerator(feature);
            if (!path) return null;

            return (
              <path
                key={i}
                d={path}
                fill="rgba(40, 40, 40, 0.3)"
                stroke="rgba(255, 255, 255, 0.3)"
                strokeWidth="1.5"
              />
            );
          })}

          {/* Station markers */}
          {currentData.map((station, index) => {
            const coords = projection([station.lon, station.lat]);
            if (!coords) return null;

            const [x, y] = coords;
            const isSelected = selectedStation?.id === station.id;
            const isHovered = hoveredStation?.id === station.id;
            const stationColor = getStationColor(station, selectedType);

            return (
              <g
                key={station.id}
                style={{
                  animation: `fadeInScale 0.4s ease-out ${index * 0.03}s both`
                }}
              >
                {/* Outer glow */}
                <circle
                  cx={x}
                  cy={y}
                  r={isSelected || isHovered ? 20 : 16}
                  fill={stationColor}
                  opacity={0.4}
                  style={{ filter: 'blur(8px)' }}
                />

                {/* Main marker */}
                <circle
                  cx={x}
                  cy={y}
                  r={isSelected || isHovered ? 12 : 9}
                  fill={stationColor}
                  stroke="white"
                  strokeWidth={isSelected || isHovered ? 3 : 2}
                  style={{
                    cursor: 'pointer',
                    filter: 'url(#glow)',
                    transition: 'all 0.2s ease'
                  }}
                  onClick={() => setSelectedStation(isSelected ? null : station)}
                  onMouseEnter={() => setHoveredStation(station)}
                  onMouseLeave={() => setHoveredStation(null)}
                />
                
                {/* Inner shine */}
                <circle
                  cx={x - 3}
                  cy={y - 3}
                  r={3}
                  fill="white"
                  opacity={0.6}
                  style={{ pointerEvents: 'none' }}
                />
              </g>
            );
          })}

          {/* Hover tooltip */}
          {hoveredStation && !selectedStation && (() => {
            const coords = projection([hoveredStation.lon, hoveredStation.lat]);
            if (!coords) return null;
            const [x, y] = coords;

            // Calculate tooltip dimensions based on text length
            const cityText = `${hoveredStation.city}, ${hoveredStation.state}`;
            const tempText = `${hoveredStation.fcstTemp}°F (Record: ${hoveredStation.recordTemp}°F in ${hoveredStation.recordYear})`;
            const maxTextLength = Math.max(cityText.length, tempText.length);
            const tooltipWidth = Math.max(240, maxTextLength * 8); // Tighter fit with better scaling
            const tooltipHeight = 55; // Adjusted height
            const tooltipTextColor = getStationTextColor(hoveredStation, selectedType);

            return (
              <g transform={`translate(${x}, ${y - 38})`} style={{ pointerEvents: 'none' }}>
                <rect
                  x={-tooltipWidth / 2}
                  y={-tooltipHeight}
                  width={tooltipWidth}
                  height={tooltipHeight}
                  rx="6"
                  fill="rgba(0,0,0,0.95)"
                  stroke="white"
                  strokeWidth="2"
                />
                <text
                  x="0"
                  y={-tooltipHeight + 18}
                  textAnchor="middle"
                  fill="white"
                  fontSize="13"
                  fontWeight="bold"
                >
                  {cityText}
                </text>
                <text
                  x="0"
                  y={-tooltipHeight + 36}
                  textAnchor="middle"
                  fill={tooltipTextColor}
                  fontSize="11.5"
                  fontWeight="bold"
                >
                  {tempText}
                </text>
              </g>
            );
          })()}
          </g> {/* End Zoomable/Pannable Group */}
          </svg>

          {/* Loading indicator */}
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-80">
              <div className="text-center">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-white border-t-transparent mx-auto mb-4"></div>
                <div className="text-xl">Loading NDFD records...</div>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Station Detail Popup on Map */}
      {selectedStation && (() => {
        const coords = projection([selectedStation.lon, selectedStation.lat]);
        if (!coords) return null;

        const [x, y] = coords;
        const popupColor = getStationColor(selectedStation, selectedType);

        // Calculate initial position if not dragged yet
        let popupX, popupY;
        if (popupPosition) {
          // Use dragged position
          popupX = popupPosition.x;
          popupY = popupPosition.y;
        } else {
          // Default position: to the right of marker
          popupX = x + 20;
          popupY = y - 200;

          // If too far right, position to the left
          if (popupX + 300 > dimensions.width) {
            popupX = x - 320;
          }

          // If too far up, position below
          if (popupY < 0) {
            popupY = y + 20;
          }
        }

        return (
          <>
            {/* Semi-transparent overlay to close popup */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.3)',
                zIndex: 25
              }}
              onClick={() => {
                setSelectedStation(null);
                setPopupPosition(null);
              }}
            />

            {/* Station Detail Popup */}
            <div
              style={{
                position: 'absolute',
                left: `${popupX}px`,
                top: `${popupY}px`,
                width: '300px',
                backgroundColor: '#1a1a1a',
                border: '3px solid white',
                borderRadius: '12px',
                padding: '16px',
                zIndex: 30,
                boxShadow: '0 10px 40px rgba(0,0,0,0.8)',
                animation: 'popupSlideIn 0.2s ease-out',
                cursor: isDraggingPopup ? 'grabbing' : 'grab',
                userSelect: 'none',
                WebkitUserSelect: 'none',
                MozUserSelect: 'none',
                msUserSelect: 'none'
              }}
              onClick={e => e.stopPropagation()}
              onMouseDown={handlePopupMouseDown}
              onMouseMove={handlePopupMouseMove}
              onMouseUp={handlePopupMouseUp}
              onMouseLeave={handlePopupMouseUp}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: '900', marginBottom: '4px', color: '#fff' }}>
                    {selectedStation.city}
                  </h3>
                  <p style={{ fontSize: '0.75rem', color: '#aaa' }}>
                    {selectedStation.state} • Station: {selectedStation.id}
                  </p>
                </div>
                <button
                  onClick={() => {
                    setSelectedStation(null);
                    setPopupPosition(null);
                  }}
                  style={{
                    color: '#888',
                    fontSize: '1.5rem',
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '50%',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                  onMouseEnter={e => {
                    e.target.style.color = '#fff';
                    e.target.style.backgroundColor = '#2a2a2a';
                  }}
                  onMouseLeave={e => {
                    e.target.style.color = '#888';
                    e.target.style.backgroundColor = 'transparent';
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#bbb', fontSize: '0.875rem' }}>Forecast Temp</span>
                    <span style={{ fontSize: '2rem', fontWeight: '900', color: popupColor }}>
                      {selectedStation.fcstTemp}°F
                    </span>
                  </div>
                </div>

                <div style={{ backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: '8px', padding: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ color: '#bbb', fontSize: '0.875rem' }}>Current Record</span>
                    <span style={{ fontSize: '1.5rem', fontWeight: '700', color: '#fff' }}>
                      {selectedStation.recordTemp}°F
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#bbb', fontSize: '0.875rem' }}>Set In</span>
                    <span style={{ fontSize: '1rem', color: '#fff' }}>{selectedStation.recordYear}</span>
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: popupColor,
                    borderRadius: '8px',
                    padding: '12px',
                    textAlign: 'center'
                  }}
                >
                  <span style={{ fontSize: '1.25rem', fontWeight: '900', textTransform: 'uppercase', color: '#fff' }}>
                    {getStatusText(selectedStation.diff, selectedType)} RECORD
                  </span>
                  <p style={{ fontSize: '0.75rem', marginTop: '4px', opacity: 0.95, color: '#fff' }}>
                    {Math.abs(selectedStation.diff)}°F {selectedStation.diff > 0 ? 'above' : selectedStation.diff < 0 ? 'below' : 'at'} record
                  </p>
                </div>

                <p style={{ fontSize: '0.65rem', color: '#888', textAlign: 'center', marginTop: '4px' }}>
                  NDFD forecast vs ThreadEx historical records
                </p>
              </div>
            </div>
          </>
        );
      })()}

      {/* Records Summary Table */}
      <div style={{ backgroundColor: '#1a1a1a', borderTop: '1px solid #333', padding: '20px 24px' }}>
        <div style={{ maxWidth: '100%' }}>
          <h3 style={{ fontSize: '0.75rem', fontWeight: '700', color: '#888', marginBottom: '12px', letterSpacing: '0.1em' }}>RECORD COUNTS BY DAY</h3>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '0.875rem', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #444' }}>
                  <th style={{ textAlign: 'left', padding: '8px 16px 8px 0', color: '#888', fontWeight: '600' }}></th>
                  {[1,2,3,4,5,6,7].map(d => (
                    <th key={d} style={{
                      padding: '8px 12px',
                      color: selectedDay === d ? '#fff' : '#888',
                      backgroundColor: selectedDay === d ? '#2a2a2a' : 'transparent',
                      fontWeight: '700',
                      textAlign: 'center'
                    }}>
                      D{d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(recordTypes).map(([key, { label, color }]) => (
                  <tr key={key} style={{ borderBottom: '1px solid #2a2a2a' }}>
                    <td style={{ padding: '10px 16px 10px 0', fontWeight: '600', color }}>{label}</td>
                    {[1,2,3,4,5,6,7].map(d => {
                      const count = totalCounts[`d${d}`]?.[key] || 0;
                      return (
                        <td
                          key={d}
                          style={{
                            padding: '10px 12px',
                            textAlign: 'center',
                            backgroundColor: selectedDay === d ? '#2a2a2a' : 'transparent',
                            fontWeight: selectedDay === d ? '700' : '500',
                            color: count > 0 ? color : '#555'
                          }}
                        >
                          {count}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Legend & Footer */}
      <div style={{ backgroundColor: '#111', borderTop: '2px solid #333', padding: '24px 0' }}>
        <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '0 20px' }}>
          {/* Temperature color scale */}
          <div style={{
            backgroundColor: '#1a1a1a',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '16px',
            border: '1px solid #2a2a2a'
          }}>
            <p style={{
              fontSize: '0.85rem',
              color: '#aaa',
              marginBottom: '12px',
              fontWeight: '600',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Temperature Range (°F)
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{
                fontSize: '0.9rem',
                color: '#fff',
                fontWeight: '700',
                minWidth: '40px'
              }}>
                {tempRange.min}°
              </span>
              <div
                style={{
                  flex: 1,
                  height: '24px',
                  borderRadius: '12px',
                  background: 'linear-gradient(to right, #9400d3, #4b0082, #0000cd, #0066ff, #00bfff, #00ced1, #2e8b57, #9acd32, #ffff00, #ffa500, #ff4500, #dc143c, #ffb6c1, #ffffff)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
                }}
              />
              <span style={{
                fontSize: '0.9rem',
                color: '#fff',
                fontWeight: '700',
                minWidth: '40px',
                textAlign: 'right'
              }}>
                {tempRange.max}°
              </span>
            </div>
          </div>

          {/* Record type legend */}
          <div style={{
            backgroundColor: '#1a1a1a',
            borderRadius: '12px',
            padding: '20px',
            marginBottom: '16px',
            border: '1px solid #2a2a2a'
          }}>
            <p style={{
              fontSize: '0.85rem',
              color: '#aaa',
              marginBottom: '16px',
              fontWeight: '600',
              textTransform: 'uppercase',
              letterSpacing: '0.05em'
            }}>
              Record Types
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px' }}>
              {Object.entries(recordTypes).map(([key, { label, color }]) => (
                <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div
                    style={{
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      border: '3px solid white',
                      backgroundColor: color,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.3)'
                    }}
                  />
                  <span style={{ fontSize: '0.9rem', color: '#fff', fontWeight: '500' }}>{label}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{
            backgroundColor: '#1a1a1a',
            borderRadius: '12px',
            padding: '16px 20px',
            border: '1px solid #2a2a2a'
          }}>
            <p style={{ fontSize: '0.8rem', color: '#888', margin: 0, lineHeight: 1.6 }}>
              <span style={{ color: '#aaa', fontWeight: '600' }}>Source:</span> NOAA/NWS Weather Prediction Center NDFD Records Display •
              Stations within 1°F of record are plotted •
              <a
                href="https://www.wpc.ncep.noaa.gov/exper/ndfd/ndfd.html"
                style={{ color: '#60a5fa', textDecoration: 'none', fontWeight: '500' }}
                target="_blank"
                rel="noopener noreferrer"
                onMouseEnter={(e) => e.currentTarget.style.textDecoration = 'underline'}
                onMouseLeave={(e) => e.currentTarget.style.textDecoration = 'none'}
              >
                View Official WPC Data
              </a>
            </p>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes fadeInScale {
          from { 
            opacity: 0; 
            transform: scale(0);
          }
          to { 
            opacity: 1; 
            transform: scale(1);
          }
        }
        
        @keyframes modalSlideIn {
          from {
            opacity: 0;
            transform: translateY(-20px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }
      `}</style>
    </div>
  );
};

export default NDFDRecordsMap;
