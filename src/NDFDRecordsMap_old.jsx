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
  himax: { label: 'High Max', color: '#ff3333', description: 'Record highest maximum temperature' },
  lomin: { label: 'Low Min', color: '#3388ff', description: 'Record lowest minimum temperature' },
  lomax: { label: 'Low Max', color: '#66bbff', description: 'Record lowest maximum temperature' },
  himin: { label: 'High Min', color: '#ff8833', description: 'Record highest minimum temperature' }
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
  const [dimensions] = useState({ width: 960, height: 600 });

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

  // Get current day's data
  const dayKey = `d${selectedDay}`;
  const currentDayData = recordsData?.[dayKey] || { himax: [], lomin: [], lomax: [], himin: [] };
  const currentData = currentDayData[selectedType] || [];
  
  // Create projection for US map (Albers USA)
  const projection = d3.geoAlbersUsa()
    .scale(1200)
    .translate([dimensions.width / 2, dimensions.height / 2]);

  const pathGenerator = d3.geoPath().projection(projection);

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
    return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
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
    <div className="min-h-screen bg-black text-white" style={{ fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif" }}>
      {/* Header */}
      <div className="bg-black border-b-4 border-white">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div style={{ 
              width: 0, 
              height: 0, 
              borderTop: '10px solid transparent',
              borderLeft: '16px solid white',
              borderBottom: '10px solid transparent'
            }}/>
            <div>
              <h1 className="text-2xl md:text-3xl font-black tracking-tight uppercase">
                A Record Warm Christmas Is In Store
              </h1>
              <p className="text-sm md:text-base text-gray-300 font-medium tracking-wide">
                NDFD FORECAST RECORDS (TIE OR BREAK/NEAR)
              </p>
            </div>
          </div>
          <div className="hidden md:block text-right">
            <span className="text-xl font-black tracking-wider">
              MAX VEL<span className="text-red-500">●</span>CITY
            </span>
            {lastUpdated && (
              <p className="text-xs text-gray-500">
                Updated: {new Date(lastUpdated).toLocaleTimeString()}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-gray-900 border-b border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-3">
          <div className="flex flex-wrap gap-4 items-center justify-between">
            {/* Record Type Selector */}
            <div className="flex flex-wrap gap-2">
              {Object.entries(recordTypes).map(([key, { label, color }]) => (
                <button
                  key={key}
                  onClick={() => setSelectedType(key)}
                  className={`px-3 py-1.5 rounded font-semibold text-sm transition-all ${
                    selectedType === key 
                      ? 'ring-2 ring-white shadow-lg transform scale-105' 
                      : 'opacity-60 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: color }}
                >
                  {label}
                  <span className="ml-2 px-1.5 py-0.5 bg-black bg-opacity-30 rounded text-xs">
                    {getRecordCount(key)}
                  </span>
                </button>
              ))}
            </div>

            {/* Day Selector with counts */}
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5, 6, 7].map(day => {
                const dayCount = totalCounts[`d${day}`]?.total || 0;
                return (
                  <button
                    key={day}
                    onClick={() => setSelectedDay(day)}
                    className={`w-12 h-12 rounded font-bold transition-all flex flex-col items-center justify-center ${
                      selectedDay === day 
                        ? 'bg-red-600 text-white ring-2 ring-white' 
                        : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                    }`}
                  >
                    <span className="text-sm">D{day}</span>
                    <span className="text-xs opacity-75">{dayCount}</span>
                  </button>
                );
              })}
            </div>
          </div>
          
          <div className="flex justify-between items-center mt-2">
            <p className="text-gray-400 text-sm">
              Showing forecast for: <span className="text-white font-semibold">{formatDate(selectedDay)}</span>
              {currentData.length === 0 && !loading && (
                <span className="ml-2 text-yellow-400">(No {recordTypes[selectedType].label} records forecast)</span>
              )}
            </p>
            {error && (
              <p className="text-yellow-500 text-xs">Using cached data - API unavailable</p>
            )}
          </div>
        </div>
      </div>

      {/* Map Container */}
      <div className="relative bg-black">
        <svg 
          viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
          className="w-full"
          style={{ maxHeight: '70vh' }}
        >
          <defs>
            {/* Temperature color gradient background */}
            <linearGradient id="tempGradientBg" x1="0%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#2d0a5e" />
              <stop offset="10%" stopColor="#1a237e" />
              <stop offset="25%" stopColor="#0044aa" />
              <stop offset="40%" stopColor="#00aaff" />
              <stop offset="55%" stopColor="#ffff00" />
              <stop offset="70%" stopColor="#ff8800" />
              <stop offset="85%" stopColor="#ff4400" />
              <stop offset="100%" stopColor="#990033" />
            </linearGradient>
            
            {/* Glow filter for markers */}
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
              <feMerge>
                <feMergeNode in="coloredBlur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>

          {/* Temperature gradient background */}
          <rect width={dimensions.width} height={dimensions.height} fill="url(#tempGradientBg)" />

          {/* US States Boundaries */}
          {usGeoData && usGeoData.features.map((feature, i) => {
            const path = pathGenerator(feature);
            if (!path) return null;
            
            return (
              <path
                key={i}
                d={path}
                fill="transparent"
                stroke="#000"
                strokeWidth="1.5"
                opacity="0.6"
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
                  fill={recordTypes[selectedType].color}
                  opacity={0.4}
                  style={{ filter: 'blur(8px)' }}
                />
                
                {/* Main marker */}
                <circle
                  cx={x}
                  cy={y}
                  r={isSelected || isHovered ? 12 : 9}
                  fill={recordTypes[selectedType].color}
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
            
            return (
              <g transform={`translate(${x}, ${y - 30})`} style={{ pointerEvents: 'none' }}>
                <rect 
                  x="-85" 
                  y="-45" 
                  width="170" 
                  height="40" 
                  rx="6" 
                  fill="rgba(0,0,0,0.95)"
                  stroke="white"
                  strokeWidth="2"
                />
                <text 
                  x="0" 
                  y="-22" 
                  textAnchor="middle" 
                  fill="white" 
                  fontSize="14" 
                  fontWeight="bold"
                >
                  {hoveredStation.city}, {hoveredStation.state}
                </text>
                <text 
                  x="0" 
                  y="-6" 
                  textAnchor="middle" 
                  fill={recordTypes[selectedType].color}
                  fontSize="12" 
                  fontWeight="bold"
                >
                  {hoveredStation.fcstTemp}°F (Record: {hoveredStation.recordTemp}°F)
                </text>
              </g>
            );
          })()}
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

      {/* Station Detail Modal */}
      {selectedStation && (
        <div 
          className="fixed inset-0 flex items-center justify-center z-30 p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.85)' }}
          onClick={() => setSelectedStation(null)}
        >
          <div 
            className="bg-gray-900 border-2 border-white rounded-xl max-w-md w-full p-6 shadow-2xl transform transition-all"
            style={{ animation: 'modalSlideIn 0.3s ease-out' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="text-2xl font-black">{selectedStation.city}</h3>
                <p className="text-gray-400">{selectedStation.state} • Station: {selectedStation.id}</p>
              </div>
              <button 
                onClick={() => setSelectedStation(null)}
                className="text-gray-400 hover:text-white text-3xl leading-none w-10 h-10 flex items-center justify-center rounded-full hover:bg-gray-800 transition-colors"
              >
                ×
              </button>
            </div>
            
            <div className="space-y-4">
              <div className="rounded-lg p-4" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <div className="flex justify-between items-center">
                  <span className="text-gray-400">Forecast Temp</span>
                  <span className="text-4xl font-black" style={{ color: recordTypes[selectedType].color }}>
                    {selectedStation.fcstTemp}°F
                  </span>
                </div>
              </div>
              
              <div className="rounded-lg p-4" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
                <div className="flex justify-between items-center">
                  <span className="text-gray-400">Current Record</span>
                  <span className="text-3xl font-bold text-white">
                    {selectedStation.recordTemp}°F
                  </span>
                </div>
                <div className="flex justify-between items-center mt-2">
                  <span className="text-gray-400">Set In</span>
                  <span className="text-xl text-gray-200">{selectedStation.recordYear}</span>
                </div>
              </div>
              
              <div 
                className="rounded-lg p-4 text-center"
                style={{ backgroundColor: recordTypes[selectedType].color }}
              >
                <span className="text-2xl font-black uppercase">
                  {getStatusText(selectedStation.diff, selectedType)} RECORD
                </span>
                <p className="text-sm opacity-90 mt-1">
                  {Math.abs(selectedStation.diff)}°F {selectedStation.diff > 0 ? 'above' : selectedStation.diff < 0 ? 'below' : 'at'} record
                </p>
              </div>
              
              <p className="text-xs text-gray-500 text-center">
                Data source: NDFD forecast vs ThreadEx historical records
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Records Summary Table */}
      <div className="bg-gray-900 border-t border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <h3 className="text-sm font-bold text-gray-400 mb-3">RECORD COUNTS BY DAY</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-gray-400 border-b border-gray-700">
                  <th className="text-left py-2 pr-4">Type</th>
                  {[1,2,3,4,5,6,7].map(d => (
                    <th key={d} className={`px-3 py-2 ${selectedDay === d ? 'text-white bg-gray-800' : ''}`}>
                      D{d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.entries(recordTypes).map(([key, { label, color }]) => (
                  <tr key={key} className="border-b border-gray-800">
                    <td className="py-2 pr-4 font-medium" style={{ color }}>{label}</td>
                    {[1,2,3,4,5,6,7].map(d => {
                      const count = totalCounts[`d${d}`]?.[key] || 0;
                      return (
                        <td 
                          key={d} 
                          className={`px-3 py-2 text-center ${selectedDay === d ? 'bg-gray-800 font-bold' : ''}`}
                          style={{ color: count > 0 ? color : '#666' }}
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
      <div className="bg-gray-900 border-t border-gray-700">
        <div className="max-w-7xl mx-auto px-4 py-4">
          {/* Temperature color scale */}
          <div className="mb-4">
            <p className="text-xs text-gray-400 mb-2">Temperature (°F)</p>
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-400">-30</span>
              <div 
                className="flex-1 h-4 rounded"
                style={{
                  background: 'linear-gradient(to right, #2d0a5e, #1a237e, #0044aa, #00aaff, #88ff88, #ffff00, #ff8800, #ff4400, #990033)'
                }}
              />
              <span className="text-xs text-gray-400">110+</span>
            </div>
          </div>
          
          {/* Record type legend */}
          <div className="flex flex-wrap gap-6 text-sm mb-3">
            {Object.entries(recordTypes).map(([key, { label, color }]) => (
              <div key={key} className="flex items-center gap-2">
                <div 
                  className="w-4 h-4 rounded-full border-2 border-white"
                  style={{ backgroundColor: color }}
                />
                <span>{label}</span>
              </div>
            ))}
          </div>
          
          <p className="text-xs text-gray-500">
            Source: NOAA/NWS Weather Prediction Center NDFD Records Display • 
            Stations within 1°F of record are plotted • 
            <a 
              href="https://www.wpc.ncep.noaa.gov/exper/ndfd/ndfd.html" 
              className="text-blue-400 hover:underline ml-1" 
              target="_blank" 
              rel="noopener noreferrer"
            >
              View Official WPC Data
            </a>
          </p>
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
