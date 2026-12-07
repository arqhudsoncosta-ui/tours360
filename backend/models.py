from database import db, BaseEntity


class VirtualTour(BaseEntity):
    __tablename__ = 'virtual_tours'

    title = db.Column(db.String(255), nullable=False)
    slug = db.Column(db.String(100), unique=True, index=True, nullable=False)
    description = db.Column(db.Text)
    client_name = db.Column(db.String(255))
    project_id = db.Column(db.Integer, nullable=True)
    active_obra_id = db.Column(db.Integer, nullable=True)
    initial_scene_id = db.Column(db.Integer, nullable=True)
    logo_url = db.Column(db.String(500))
    whatsapp_contact = db.Column(db.String(50))
    is_public = db.Column(db.Boolean, default=True)
    views_count = db.Column(db.Integer, default=0)

    scenes = db.relationship('TourScene', backref='tour', cascade='all, delete-orphan', lazy=True)

    def to_dict(self, include_scenes=False):
        data = {
            'id': self.id,
            'title': self.title,
            'slug': self.slug,
            'description': self.description,
            'client_name': self.client_name,
            'project_id': self.project_id,
            'active_obra_id': self.active_obra_id,
            'initial_scene_id': self.initial_scene_id,
            'logo_url': self.logo_url,
            'whatsapp_contact': self.whatsapp_contact,
            'is_public': self.is_public if self.is_public is not None else True,
            'views_count': self.views_count or 0,
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }
        if include_scenes:
            sorted_scenes = sorted(self.scenes, key=lambda s: s.order_index or 0)
            data['scenes'] = [s.to_dict() for s in sorted_scenes]
        return data


class TourScene(BaseEntity):
    __tablename__ = 'tour_scenes'

    tour_id = db.Column(db.Integer, db.ForeignKey('virtual_tours.id'), nullable=False)
    name = db.Column(db.String(100), nullable=False)
    image_url = db.Column(db.String(500), nullable=False)
    thumbnail_url = db.Column(db.String(500))
    order_index = db.Column(db.Integer, default=0)
    default_yaw = db.Column(db.Float, default=0.0)
    default_pitch = db.Column(db.Float, default=0.0)
    hotspots = db.Column(db.JSON, default=list)

    def to_dict(self):
        return {
            'id': self.id,
            'tour_id': self.tour_id,
            'name': self.name,
            'image_url': self.image_url,
            'thumbnail_url': self.thumbnail_url or self.image_url,
            'order_index': self.order_index or 0,
            'default_yaw': self.default_yaw or 0.0,
            'default_pitch': self.default_pitch or 0.0,
            'hotspots': self.hotspots or [],
            'created_at': self.created_at.isoformat() if self.created_at else None,
            'updated_at': self.updated_at.isoformat() if self.updated_at else None
        }

